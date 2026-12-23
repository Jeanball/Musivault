import { describe, expect, it } from 'vitest';
import { analyzeViewfinderFrame, pickRearCameraIndex, selectScannerHint, selectSwitchableCameras } from './barcodeFeedback';

function makeSolidFrame(luma: number, width = 20, height = 10): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let i = 0; i < width * height; i++) {
        data[i * 4] = luma;
        data[i * 4 + 1] = luma;
        data[i * 4 + 2] = luma;
        data[i * 4 + 3] = 255;
    }
    return data;
}

function makeStripedFrame(width = 20, height = 10): Uint8ClampedArray {
    const data = new Uint8ClampedArray(width * height * 4);
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const v = x % 2 === 0 ? 30 : 210;
            const i = (y * width + x) * 4;
            data[i] = v;
            data[i + 1] = v;
            data[i + 2] = v;
            data[i + 3] = 255;
        }
    }
    return data;
}

describe('analyzeViewfinderFrame', () => {
    it('reports low brightness on a dark frame', () => {
        const metrics = analyzeViewfinderFrame(makeSolidFrame(20), 20, 10);
        expect(metrics.meanBrightness).toBeLessThan(30);
        expect(metrics.horizontalSharpness).toBe(0);
    });

    it('reports high horizontal sharpness on sharp vertical barcode stripes', () => {
        const metrics = analyzeViewfinderFrame(makeStripedFrame(), 20, 10);
        expect(metrics.meanBrightness).toBeGreaterThan(100);
        expect(metrics.meanBrightness).toBeLessThan(140);
        expect(metrics.horizontalSharpness).toBeGreaterThan(100);
    });
});

describe('selectScannerHint', () => {
    const goodMetrics = { meanBrightness: 130, horizontalSharpness: 25, brightRatio: 0.05 };

    it('flags dark, glossy glare, and blurry frames in priority order', () => {
        expect(selectScannerHint({ metrics: { meanBrightness: 30, horizontalSharpness: 2, brightRatio: 0 } })).toBe('tooDark');
        expect(selectScannerHint({ metrics: { meanBrightness: 180, horizontalSharpness: 15, brightRatio: 0.5 } })).toBe('glare');
        expect(selectScannerHint({ metrics: { meanBrightness: 130, horizontalSharpness: 3, brightRatio: 0 } })).toBe('blurry');
        expect(selectScannerHint({ metrics: goodMetrics })).toBe('align');
    });

    it('uses live bounding box geometry to tell the user to center, move closer, or hold still', () => {
        expect(selectScannerHint({
            metrics: goodMetrics,
            detectedBox: { x: 5, y: 200, width: 300, height: 120 },
            frameWidth: 1000,
            frameHeight: 600,
        })).toBe('center');

        expect(selectScannerHint({
            metrics: goodMetrics,
            detectedBox: { x: 450, y: 200, width: 70, height: 35 },
            frameWidth: 1000,
            frameHeight: 600,
        })).toBe('moveCloser');

        expect(selectScannerHint({
            metrics: goodMetrics,
            detectedBox: { x: 300, y: 200, width: 400, height: 120 },
            frameWidth: 1000,
            frameHeight: 600,
        })).toBe('holdStill');
    });

    it('shows detected when locked', () => {
        expect(selectScannerHint({ metrics: goodMetrics, locked: true })).toBe('detected');
    });
});

describe('pickRearCameraIndex', () => {
    it('picks a French rear camera over a front camera', () => {
        expect(pickRearCameraIndex([
            { id: 'c0', label: 'Caméra avant' },
            { id: 'c1', label: 'Caméra arrière' },
        ])).toBe(1);
    });

    it('prefers the main rear lens over ultra-wide or telephoto lenses', () => {
        expect(pickRearCameraIndex([
            { id: 'c0', label: 'Front Camera' },
            { id: 'c1', label: 'Back Ultra Wide Camera' },
            { id: 'c2', label: 'Back Camera' },
            { id: 'c3', label: 'Back Telephoto Camera' },
        ])).toBe(2);
    });

    it('falls back to a non-front camera when rear labels are generic', () => {
        expect(pickRearCameraIndex([
            { id: 'c0', label: 'Front-facing camera' },
            { id: 'c1', label: 'camera2 0' },
        ])).toBe(1);
    });
});

describe('selectSwitchableCameras', () => {
    it('collapses multiple rear lenses to [main rear, front] so one tap swaps sides', () => {
        const result = selectSwitchableCameras([
            { id: 'front', label: 'Front Camera' },
            { id: 'uw', label: 'Back Ultra Wide Camera' },
            { id: 'main', label: 'Back Camera' },
            { id: 'tele', label: 'Back Telephoto Camera' },
        ]);
        expect(result.map(c => c.id)).toEqual(['main', 'front']);
    });

    it('works with French labels and keeps generic webcams intact', () => {
        expect(selectSwitchableCameras([
            { id: 'f', label: 'Caméra avant' },
            { id: 'r1', label: 'Caméra arrière ultra grand-angle' },
            { id: 'r2', label: 'Caméra arrière' },
        ]).map(c => c.id)).toEqual(['r2', 'f']);

        expect(selectSwitchableCameras([
            { id: 'w1', label: 'USB Webcam 1' },
            { id: 'w2', label: 'USB Webcam 2' },
        ]).map(c => c.id)).toEqual(['w1', 'w2']);
    });
});
