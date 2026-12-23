export type ScannerHint =
    | 'align'
    | 'tooDark'
    | 'glare'
    | 'blurry'
    | 'moveCloser'
    | 'center'
    | 'holdStill'
    | 'detected';

export interface FrameMetrics {
    /** Average brightness in [0, 255]. */
    meanBrightness: number;
    /** Average horizontal edge strength (vertical bars produce high values). */
    horizontalSharpness: number;
    /** Share of pixels clipped near pure white (specular glare on glossy sleeves). */
    brightRatio: number;
}

export interface BoundingBoxLike {
    x: number;
    y: number;
    width: number;
    height: number;
}

const TOO_DARK_LUMA = 52;
const GLARE_LUMA = 225;
const GLARE_PIXEL_THRESHOLD = 245;
const GLARE_RATIO = 0.35;
/** Below this average horizontal pixel difference, 1D barcode bars are smeared out. */
const BLURRY_SHARPNESS = 7.5;
/** At 1080p, a barcode spanning ~10% of the frame is already ~190px wide and readable. */
const MIN_BOX_WIDTH_RATIO = 0.1;
const EDGE_MARGIN_RATIO = 0.03;

/**
 * Computes brightness, specular glare ratio and horizontal edge sharpness from
 * an RGBA frame cropped to the viewfinder band. Fast enough to run several
 * times a second on a small (e.g. 160x80) sample canvas.
 */
export function analyzeViewfinderFrame(data: Uint8ClampedArray, width: number, height: number): FrameMetrics {
    const pixelCount = width * height;
    if (pixelCount === 0 || data.length < pixelCount * 4) {
        return { meanBrightness: 128, horizontalSharpness: 20, brightRatio: 0 };
    }

    let lumaSum = 0;
    let brightPixels = 0;
    let edgeSum = 0;
    let edgeSamples = 0;

    for (let y = 0; y < height; y++) {
        let prevLuma = -1;
        const rowOffset = y * width * 4;
        for (let x = 0; x < width; x++) {
            const i = rowOffset + x * 4;
            // Fast Rec.601 luma approximation
            const luma = (data[i] * 77 + data[i + 1] * 150 + data[i + 2] * 29) >> 8;
            lumaSum += luma;
            if (luma >= GLARE_PIXEL_THRESHOLD) brightPixels++;
            if (prevLuma >= 0) {
                edgeSum += Math.abs(luma - prevLuma);
                edgeSamples++;
            }
            prevLuma = luma;
        }
    }

    return {
        meanBrightness: lumaSum / pixelCount,
        horizontalSharpness: edgeSamples > 0 ? edgeSum / edgeSamples : 0,
        brightRatio: brightPixels / pixelCount,
    };
}

export interface CameraDeviceLike {
    id: string;
    label: string;
}

const REAR_KEYWORDS = ['back', 'rear', 'environment', 'arrière', 'arriere', 'trasera', 'posteriore', 'traseira', 'rück', 'ruck', '后置'];
const FRONT_KEYWORDS = ['front', 'user', 'selfie', 'avant', 'frontal', 'frontale', 'vorne', '前置'];
const SECONDARY_REAR_KEYWORDS = ['ultra', 'tele', 'macro', 'depth', 'tof', 'mono'];

/**
 * Returns the list of cameras to expose in the switcher, with the primary rear
 * camera first. Modern phones expose several rear lenses (main, ultra-wide,
 * telephoto, macro); collapsing them to [primaryRear, primaryFront] ensures one
 * tap on "Switch camera" flips immediately between rear and front instead of
 * stepping through multiple rear lenses.
 */
export function selectSwitchableCameras<T extends CameraDeviceLike>(devices: T[]): T[] {
    if (devices.length <= 1) return devices;

    const normalized = devices.map((device, index) => ({
        device,
        index,
        label: (device.label || '').toLowerCase(),
    }));

    const rearMatches = normalized.filter(
        d => REAR_KEYWORDS.some(k => d.label.includes(k)) && !FRONT_KEYWORDS.some(k => d.label.includes(k))
    );
    const frontMatches = normalized.filter(
        d => FRONT_KEYWORDS.some(k => d.label.includes(k)) && !REAR_KEYWORDS.some(k => d.label.includes(k))
    );

    if (rearMatches.length > 0 && frontMatches.length > 0) {
        const primaryRear = rearMatches.find(
            d => !SECONDARY_REAR_KEYWORDS.some(k => d.label.includes(k))
        ) ?? rearMatches[0];
        const primaryFront = frontMatches.find(
            d => !SECONDARY_REAR_KEYWORDS.some(k => d.label.includes(k))
        ) ?? frontMatches[0];
        return [primaryRear.device, primaryFront.device];
    }

    const rearIndex = pickRearCameraIndex(devices);
    if (rearIndex === 0) return devices;
    return [devices[rearIndex], ...devices.filter((_, i) => i !== rearIndex)];
}

/**
 * Picks the main rear camera index from `Html5Qrcode.getCameras()` results,
 * supporting localised OS labels (e.g. "Caméra arrière") and preferring the
 * primary autofocus lens over ultra-wide/telephoto/macro lenses.
 */
export function pickRearCameraIndex(devices: CameraDeviceLike[]): number {
    if (devices.length <= 1) return 0;

    const normalized = devices.map((d, index) => ({
        index,
        label: (d.label || '').toLowerCase(),
    }));

    const rearMatches = normalized.filter(
        d => REAR_KEYWORDS.some(k => d.label.includes(k)) && !FRONT_KEYWORDS.some(k => d.label.includes(k))
    );

    if (rearMatches.length > 0) {
        const primaryRear = rearMatches.find(
            d => !SECONDARY_REAR_KEYWORDS.some(k => d.label.includes(k))
        );
        return (primaryRear ?? rearMatches[0]).index;
    }

    // If only front cameras are explicitly labelled, pick the first non-front camera.
    const nonFront = normalized.find(d => !FRONT_KEYWORDS.some(k => d.label.includes(k)));
    if (nonFront) return nonFront.index;

    return 0;
}

/**
 * Picks the single most actionable hint to display to the user based on live
 * bounding-box geometry (when native BarcodeDetector spots a code) and frame
 * quality metrics.
 */
export function selectScannerHint(params: {
    metrics: FrameMetrics;
    detectedBox?: BoundingBoxLike | null;
    frameWidth?: number;
    frameHeight?: number;
    locking?: boolean;
    locked?: boolean;
}): ScannerHint {
    const { metrics, detectedBox, frameWidth = 0, frameHeight = 0, locking = false, locked = false } = params;

    if (locked) return 'detected';

    if (detectedBox && frameWidth > 0 && frameHeight > 0) {
        const widthRatio = detectedBox.width / frameWidth;
        const marginX = frameWidth * EDGE_MARGIN_RATIO;
        const marginY = frameHeight * EDGE_MARGIN_RATIO;
        const touchesEdge =
            detectedBox.x <= marginX ||
            detectedBox.y <= marginY ||
            detectedBox.x + detectedBox.width >= frameWidth - marginX ||
            detectedBox.y + detectedBox.height >= frameHeight - marginY;

        if (touchesEdge) return 'center';
        if (widthRatio < MIN_BOX_WIDTH_RATIO) return 'moveCloser';
        return 'holdStill';
    }

    if (locking) return 'holdStill';
    if (metrics.meanBrightness < TOO_DARK_LUMA) return 'tooDark';
    if (metrics.meanBrightness > GLARE_LUMA || metrics.brightRatio > GLARE_RATIO) return 'glare';
    if (metrics.horizontalSharpness < BLURRY_SHARPNESS) return 'blurry';
    return 'align';
}
