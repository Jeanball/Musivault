import React, { useEffect, useRef, useState } from 'react';
import { Html5Qrcode, Html5QrcodeSupportedFormats } from 'html5-qrcode';
import { useTranslation } from 'react-i18next';
import { X, Camera, SwitchCamera, Flashlight, FlashlightOff, ZoomIn } from 'lucide-react';
import {
    analyzeViewfinderFrame,
    selectScannerHint,
    selectSwitchableCameras,
    type BoundingBoxLike,
    type ScannerHint,
} from '../../utils/barcodeFeedback';

/** Retail 1D formats used on vinyl, CD and cassette sleeves. */
const BARCODE_FORMATS = [
    Html5QrcodeSupportedFormats.EAN_13,
    Html5QrcodeSupportedFormats.EAN_8,
    Html5QrcodeSupportedFormats.UPC_A,
    Html5QrcodeSupportedFormats.UPC_E,
    Html5QrcodeSupportedFormats.CODE_128,
];

const NATIVE_BARCODE_FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'];

/** Require two identical reads inside this window to prevent single-digit misreads. */
const CONFIRM_WINDOW_MS = 1500;
const FEEDBACK_INTERVAL_MS = 130;
const SAMPLE_WIDTH = 160;
const SAMPLE_HEIGHT = 80;

interface NativeDetectedBarcode {
    rawValue: string;
    boundingBox: DOMRectReadOnly;
}

interface NativeBarcodeDetector {
    detect(source: HTMLVideoElement): Promise<NativeDetectedBarcode[]>;
}

interface NativeBarcodeDetectorConstructor {
    new (options?: { formats?: string[] }): NativeBarcodeDetector;
    getSupportedFormats?: () => Promise<string[]>;
}

interface ZoomState {
    min: number;
    max: number;
    current: number;
    presets: number[];
}

interface BarcodeScannerModalProps {
    isOpen: boolean;
    onClose: () => void;
    onScanSuccess: (decodedText: string) => void;
}

const HINT_KEYS: Record<ScannerHint, string> = {
    align: 'barcodeScanner.hintAlign',
    tooDark: 'barcodeScanner.hintTooDark',
    glare: 'barcodeScanner.hintGlare',
    blurry: 'barcodeScanner.hintBlurry',
    moveCloser: 'barcodeScanner.hintMoveCloser',
    center: 'barcodeScanner.hintCenter',
    holdStill: 'barcodeScanner.hintHoldStill',
    detected: 'barcodeScanner.hintDetected',
};

const BarcodeScannerModal: React.FC<BarcodeScannerModalProps> = ({ isOpen, onClose, onScanSuccess }) => {
    const { t } = useTranslation();
    const scannerRef = useRef<Html5Qrcode | null>(null);
    const readerContainerRef = useRef<HTMLDivElement | null>(null);
    const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const sampleCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const nativeDetectorRef = useRef<NativeBarcodeDetector | null>(null);
    const feedbackTimerRef = useRef<number | null>(null);

    /** Prevents firing multiple callbacks while the camera is stopping asynchronously. */
    const hasScannedRef = useRef(false);
    /** Tracks the previous read so we confirm on two matching reads. */
    const lastReadRef = useRef<{ code: string; at: number } | null>(null);
    const lockedTimerRef = useRef<number | null>(null);
    /** Monotonic counter to discard stale async starts after close/reopen. */
    const startSeqRef = useRef(0);

    const [isScanning, setIsScanning] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [cameras, setCameras] = useState<{ id: string; label: string }[]>([]);
    const [selectedCameraIndex, setSelectedCameraIndex] = useState(0);
    const [hint, setHint] = useState<ScannerHint>('align');
    const [torchSupported, setTorchSupported] = useState(false);
    const [torchOn, setTorchOn] = useState(false);
    const [zoom, setZoom] = useState<ZoomState | null>(null);

    useEffect(() => {
        let cancelled = false;
        if (isOpen) {
            hasScannedRef.current = false;
            lastReadRef.current = null;
            setHint('align');
            setError(null);
            Html5Qrcode.getCameras()
                .then((devices) => {
                    if (cancelled) return;
                    if (devices && devices.length > 0) {
                        const switchable = selectSwitchableCameras(devices);
                        setCameras(switchable);
                        setSelectedCameraIndex(0);
                    } else {
                        setError(t('barcodeScanner.noCameras'));
                    }
                })
                .catch((err) => {
                    if (cancelled) return;
                    console.error('Error getting cameras:', err);
                    setError(t('barcodeScanner.cameraError'));
                });
        }

        return () => {
            cancelled = true;
            void stopScanner(true);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen]);

    useEffect(() => {
        if (isOpen && cameras.length > 0 && !isScanning) {
            void startScanner(cameras[selectedCameraIndex].id);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [isOpen, cameras, selectedCameraIndex]);

    const initNativeDetector = async () => {
        nativeDetectorRef.current = null;
        const DetectorCtor = (window as unknown as { BarcodeDetector?: NativeBarcodeDetectorConstructor }).BarcodeDetector;
        if (!DetectorCtor) return;
        try {
            const supported = DetectorCtor.getSupportedFormats
                ? await DetectorCtor.getSupportedFormats()
                : NATIVE_BARCODE_FORMATS;
            const formats = NATIVE_BARCODE_FORMATS.filter(f => supported.includes(f));
            if (formats.length > 0) {
                nativeDetectorRef.current = new DetectorCtor({ formats });
            }
        } catch {
            nativeDetectorRef.current = null;
        }
    };

    const drawOverlayBox = (
        video: HTMLVideoElement,
        box: BoundingBoxLike | null,
        state: 'idle' | 'warn' | 'lock' | 'detected'
    ) => {
        const canvas = overlayCanvasRef.current;
        if (!canvas) return;
        const rect = video.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
            canvas.width = Math.round(rect.width);
            canvas.height = Math.round(rect.height);
        }

        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.clearRect(0, 0, canvas.width, canvas.height);

        if (!box || !video.videoWidth || !video.videoHeight) return;

        // Match `object-cover` video scaling so the box sits pixel-exact over the barcode
        const scale = Math.max(canvas.width / video.videoWidth, canvas.height / video.videoHeight);
        const offsetX = (canvas.width - video.videoWidth * scale) / 2;
        const offsetY = (canvas.height - video.videoHeight * scale) / 2;
        const x = box.x * scale + offsetX;
        const y = box.y * scale + offsetY;
        const w = box.width * scale;
        const h = box.height * scale;

        const color =
            state === 'detected'
                ? '#22c55e'
                : state === 'lock'
                    ? '#38bdf8'
                    : '#f59e0b';

        ctx.save();
        ctx.strokeStyle = color;
        ctx.lineWidth = 2.5;
        ctx.fillStyle = `${color}1f`;
        ctx.beginPath();
        ctx.roundRect(x - 6, y - 6, w + 12, h + 12, 6);
        ctx.fill();
        ctx.stroke();
        ctx.restore();
    };

    const startFeedbackLoop = () => {
        stopFeedbackLoop();
        if (!sampleCanvasRef.current) {
            const c = document.createElement('canvas');
            c.width = SAMPLE_WIDTH;
            c.height = SAMPLE_HEIGHT;
            sampleCanvasRef.current = c;
        }

        let tickCount = 0;
        let lastMetrics = { meanBrightness: 128, horizontalSharpness: 20, brightRatio: 0 };

        const runTick = async () => {
            if (hasScannedRef.current) return;
            const video = readerContainerRef.current?.querySelector('video');
            if (!video || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || !video.videoWidth || !video.videoHeight) {
                return;
            }

            // Sample brightness/sharpness every other tick (~260ms) to keep CPU usage tiny
            if (tickCount % 2 === 0) {
                const sampleCanvas = sampleCanvasRef.current!;
                const sCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });
                if (sCtx) {
                    const cropW = video.videoWidth * 0.8;
                    const cropH = video.videoHeight * 0.4;
                    const cropX = (video.videoWidth - cropW) / 2;
                    const cropY = (video.videoHeight - cropH) / 2;
                    sCtx.drawImage(video, cropX, cropY, cropW, cropH, 0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
                    const img = sCtx.getImageData(0, 0, SAMPLE_WIDTH, SAMPLE_HEIGHT);
                    lastMetrics = analyzeViewfinderFrame(img.data, SAMPLE_WIDTH, SAMPLE_HEIGHT);
                }
            }
            tickCount++;

            // Native BarcodeDetector decodes the full 1080p <video> directly (bypassing
            // html5-qrcode's CSS-pixel downscale), enabling scanning from much further away.
            let detectedBox: BoundingBoxLike | null = null;
            let nativeCode: string | null = null;
            if (nativeDetectorRef.current) {
                try {
                    const hits = await nativeDetectorRef.current.detect(video);
                    if (hits.length > 0) {
                        detectedBox = hits[0].boundingBox;
                        nativeCode = hits[0].rawValue || null;
                    }
                } catch {
                    // Ignore transient detection frame errors
                }
            }

            if (nativeCode) {
                handleDecodedCode(nativeCode);
            }

            if (hasScannedRef.current) {
                drawOverlayBox(video, detectedBox, 'detected');
                return;
            }

            const isLocking = Boolean(lastReadRef.current && Date.now() - lastReadRef.current.at < CONFIRM_WINDOW_MS);
            const nextHint = selectScannerHint({
                metrics: lastMetrics,
                detectedBox,
                frameWidth: video.videoWidth,
                frameHeight: video.videoHeight,
                locking: isLocking,
                locked: hasScannedRef.current,
            });
            setHint(nextHint);

            const boxState =
                nextHint === 'moveCloser' || nextHint === 'center'
                    ? 'warn'
                    : nextHint === 'holdStill'
                        ? 'lock'
                        : 'idle';
            drawOverlayBox(video, detectedBox, boxState);
        };

        feedbackTimerRef.current = window.setInterval(() => {
            void runTick();
        }, FEEDBACK_INTERVAL_MS);
    };

    const stopFeedbackLoop = () => {
        if (feedbackTimerRef.current !== null) {
            window.clearInterval(feedbackTimerRef.current);
            feedbackTimerRef.current = null;
        }
        if (lockedTimerRef.current !== null) {
            window.clearTimeout(lockedTimerRef.current);
            lockedTimerRef.current = null;
        }
        const canvas = overlayCanvasRef.current;
        if (canvas) {
            const ctx = canvas.getContext('2d');
            ctx?.clearRect(0, 0, canvas.width, canvas.height);
        }
    };

    const configureCameraControls = async (html5QrCode: Html5Qrcode) => {
        setTorchSupported(false);
        setTorchOn(false);
        setZoom(null);

        try {
            const rawCaps = html5QrCode.getRunningTrackCapabilities() as MediaTrackCapabilities & {
                focusMode?: string[];
            };
            if (rawCaps?.focusMode?.includes('continuous')) {
                await html5QrCode.applyVideoConstraints({
                    advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
                });
            }
        } catch {
            // Focus mode constraint is best-effort
        }

        try {
            const caps = html5QrCode.getRunningTrackCameraCapabilities();
            const torch = caps.torchFeature();
            if (torch.isSupported()) {
                setTorchSupported(true);
                setTorchOn(Boolean(torch.value()));
            }

            const zoomFeature = caps.zoomFeature();
            if (zoomFeature.isSupported()) {
                const min = zoomFeature.min();
                const max = zoomFeature.max();
                if (max > min) {
                    const current = zoomFeature.value() ?? min;
                    const candidates = [1, 1.5, 2, 3].filter(z => z >= min && z <= max);
                    const presets = candidates.length >= 2 ? candidates : [min, Number(((min + max) / 2).toFixed(1)), max];
                    setZoom({ min, max, current, presets });
                }
            }
        } catch {
            // Camera capabilities may not be exposed on all browsers (e.g. Safari)
        }
    };

    const handleDecodedCode = (decodedText: string) => {
        if (hasScannedRef.current) return;
        const now = Date.now();
        const prev = lastReadRef.current;

        // Confirm on 2 matching reads so a single blurred frame cannot return a wrong digit
        if (!prev || prev.code !== decodedText || now - prev.at > CONFIRM_WINDOW_MS) {
            lastReadRef.current = { code: decodedText, at: now };
            setHint('holdStill');
            return;
        }

        hasScannedRef.current = true;
        setHint('detected');
        if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
            navigator.vibrate(50);
        }

        // Brief green lock feedback before closing so the user sees the scan succeeded
        lockedTimerRef.current = window.setTimeout(() => {
            onScanSuccess(decodedText);
            void stopScanner();
            onClose();
        }, 220);
    };

    const startScanner = async (cameraId: string) => {
        const seq = ++startSeqRef.current;
        if (scannerRef.current) {
            await stopScanner();
        }
        if (seq !== startSeqRef.current) return;

        const createInstance = () => new Html5Qrcode("barcode-reader", {
            verbose: false,
            formatsToSupport: BARCODE_FORMATS,
            useBarCodeDetectorIfSupported: true,
        });

        let html5QrCode = createInstance();
        scannerRef.current = html5QrCode;
        setError(null);
        setHint('align');

        const scanConfig = {
            fps: 15,
            disableFlip: true,
            qrbox: (viewfinderWidth: number, viewfinderHeight: number) => ({
                width: Math.max(50, Math.min(Math.floor(viewfinderWidth * 0.9), viewfinderWidth - 4)),
                height: Math.max(50, Math.min(Math.floor(viewfinderHeight * 0.72), viewfinderHeight - 4)),
            }),
        };

        try {
            try {
                // Request HD width without forcing a landscape height on portrait phones,
                // avoiding a jarring 4:3 -> 16:9 sensor re-crop jump when the camera opens.
                await html5QrCode.start(
                    cameraId,
                    {
                        ...scanConfig,
                        videoConstraints: {
                            deviceId: { exact: cameraId },
                            width: { ideal: 1280 },
                        },
                    },
                    handleDecodedCode,
                    () => {
                        // Ignore per-frame decode misses
                    }
                );
            } catch {
                // Fallback to a fresh instance with default constraints if HD is rejected
                try { html5QrCode.clear(); } catch { /* ignore */ }
                html5QrCode = createInstance();
                scannerRef.current = html5QrCode;
                await html5QrCode.start(
                    cameraId,
                    scanConfig,
                    handleDecodedCode,
                    () => {
                        // Ignore per-frame decode misses
                    }
                );
            }

            if (seq !== startSeqRef.current) {
                try {
                    await html5QrCode.stop();
                    html5QrCode.clear();
                } catch { /* ignore */ }
                return;
            }

            await Promise.all([configureCameraControls(html5QrCode), initNativeDetector()]);
            if (seq !== startSeqRef.current) {
                try {
                    await html5QrCode.stop();
                    html5QrCode.clear();
                } catch { /* ignore */ }
                return;
            }

            // html5-qrcode resolves start() before <video> finishes its first playing frame
            // and before the phone camera finishes settling its crop/autofocus. Keep the
            // black loading cover up until the stream is actually playing and settled.
            const video = readerContainerRef.current?.querySelector('video');
            if (video && (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.videoWidth === 0)) {
                await new Promise<void>(resolve => {
                    const done = () => {
                        video.removeEventListener('playing', done);
                        video.removeEventListener('loadeddata', done);
                        window.clearTimeout(timeoutId);
                        resolve();
                    };
                    const timeoutId = window.setTimeout(done, 1200);
                    video.addEventListener('playing', done, { once: true });
                    video.addEventListener('loadeddata', done, { once: true });
                });
            }
            await new Promise<void>(resolve => window.setTimeout(resolve, 250));
            if (seq !== startSeqRef.current) return;

            setIsScanning(true);
            startFeedbackLoop();
        } catch (err) {
            if (seq !== startSeqRef.current) return;
            console.error('Error starting scanner:', err);
            setError(t('barcodeScanner.scannerError'));
            setIsScanning(false);
        }
    };

    const stopScanner = async (invalidatePending = false) => {
        if (invalidatePending) {
            startSeqRef.current++;
        }
        stopFeedbackLoop();
        if (scannerRef.current) {
            try {
                await scannerRef.current.stop();
                scannerRef.current.clear();
            } catch {
                // Ignore errors when stopping
            }
            scannerRef.current = null;
        }
        setIsScanning(false);
        setTorchSupported(false);
        setTorchOn(false);
        setZoom(null);
    };

    const handleToggleTorch = async () => {
        if (!scannerRef.current || !torchSupported) return;
        try {
            const next = !torchOn;
            await scannerRef.current.getRunningTrackCameraCapabilities().torchFeature().apply(next);
            setTorchOn(next);
        } catch {
            // Ignore unsupported torch toggle errors
        }
    };

    const handleCycleZoom = async () => {
        if (!scannerRef.current || !zoom) return;
        const idx = zoom.presets.findIndex(z => z > zoom.current + 0.05);
        const nextZoom = idx === -1 ? zoom.presets[0] : zoom.presets[idx];
        try {
            await scannerRef.current.getRunningTrackCameraCapabilities().zoomFeature().apply(nextZoom);
            setZoom(prev => (prev ? { ...prev, current: nextZoom } : null));
        } catch {
            // Ignore unsupported zoom errors
        }
    };

    const handleSwitchCamera = async () => {
        if (cameras.length > 1) {
            await stopScanner(true);
            setSelectedCameraIndex((prev) => (prev + 1) % cameras.length);
        }
    };

    const handleClose = async () => {
        await stopScanner();
        onClose();
    };

    if (!isOpen) return null;

    const frameCornerClass =
        hint === 'detected'
            ? 'border-success'
            : hint === 'holdStill'
                ? 'border-info'
                : hint === 'tooDark' || hint === 'glare' || hint === 'blurry' || hint === 'moveCloser' || hint === 'center'
                    ? 'border-warning'
                    : 'border-white/85';

    const pillBadgeClass =
        hint === 'detected'
            ? 'bg-success text-success-content'
            : hint === 'holdStill'
                ? 'bg-info text-info-content'
                : hint === 'tooDark' || hint === 'glare' || hint === 'blurry' || hint === 'moveCloser' || hint === 'center'
                    ? 'bg-warning text-warning-content'
                    : 'bg-black/70 text-white';

    return (
        <dialog className="modal modal-open">
            <div className="modal-box w-11/12 max-w-md p-0 overflow-hidden">
                {/* Compact header */}
                <div className="flex items-center justify-between px-4 py-2.5 bg-base-200">
                    <div className="flex items-center gap-2">
                        <Camera className="w-4 h-4" />
                        <h3 className="font-semibold text-base">{t('barcodeScanner.title')}</h3>
                    </div>
                    <div className="flex items-center gap-1">
                        {torchSupported && (
                            <button
                                type="button"
                                className={`btn btn-sm btn-circle ${torchOn ? 'btn-warning' : hint === 'tooDark' ? 'btn-outline btn-warning' : 'btn-ghost'}`}
                                onClick={handleToggleTorch}
                                title={t('barcodeScanner.toggleTorch')}
                                aria-label={t('barcodeScanner.toggleTorch')}
                            >
                                {torchOn ? <Flashlight className="w-4 h-4" /> : <FlashlightOff className="w-4 h-4" />}
                            </button>
                        )}
                        {zoom && (
                            <button
                                type="button"
                                className={`btn btn-sm gap-1 px-2 ${zoom.current > 1.05 ? 'btn-primary' : 'btn-ghost'}`}
                                onClick={handleCycleZoom}
                                title={t('barcodeScanner.toggleZoom')}
                                aria-label={t('barcodeScanner.toggleZoom')}
                            >
                                <ZoomIn className="w-4 h-4" />
                                <span className="text-xs font-mono">{zoom.current.toFixed(1).replace(/\.0$/, '')}x</span>
                            </button>
                        )}
                        {cameras.length > 1 && (
                            <button
                                type="button"
                                className="btn btn-ghost btn-sm btn-circle"
                                onClick={handleSwitchCamera}
                                title={t('barcodeScanner.switchCamera')}
                                aria-label={t('barcodeScanner.switchCamera')}
                            >
                                <SwitchCamera className="w-4 h-4" />
                            </button>
                        )}
                        <button
                            type="button"
                            className="btn btn-ghost btn-sm btn-circle"
                            onClick={handleClose}
                            aria-label={t('common.close', 'Close')}
                        >
                            <X className="w-4 h-4" />
                        </button>
                    </div>
                </div>

                {/* Compact horizontal camera strip */}
                <div
                    ref={readerContainerRef}
                    className="relative bg-black overflow-hidden h-56 sm:h-64"
                >
                    <div
                        id="barcode-reader"
                        className={`w-full h-full transition-opacity duration-200 ${isScanning ? 'opacity-100' : 'opacity-0'} [&_#qr-shaded-region]:hidden [&_video]:w-full! [&_video]:h-full! [&_video]:object-cover!`}
                    ></div>

                    {/* Live bounding box canvas (native BarcodeDetector) */}
                    <canvas
                        ref={overlayCanvasRef}
                        className="pointer-events-none absolute inset-0 w-full h-full z-10"
                    />

                    {/* Minimalist corner-bracket reticle + single live status pill */}
                    {isScanning && !error && (
                        <div className="pointer-events-none absolute inset-0 z-20 flex flex-col justify-between p-4">
                            <div className="relative flex-1 mx-2 my-1">
                                <span className={`absolute top-0 left-0 w-5 h-5 border-t-2 border-l-2 rounded-tl-md transition-colors duration-200 ${frameCornerClass}`} />
                                <span className={`absolute top-0 right-0 w-5 h-5 border-t-2 border-r-2 rounded-tr-md transition-colors duration-200 ${frameCornerClass}`} />
                                <span className={`absolute bottom-0 left-0 w-5 h-5 border-b-2 border-l-2 rounded-bl-md transition-colors duration-200 ${frameCornerClass}`} />
                                <span className={`absolute bottom-0 right-0 w-5 h-5 border-b-2 border-r-2 rounded-br-md transition-colors duration-200 ${frameCornerClass}`} />
                                <div className="absolute inset-x-4 top-1/2 -translate-y-1/2 h-px bg-white/35" />
                            </div>
                            <div className="flex justify-center pt-2">
                                <span className={`px-3 py-1 rounded-full text-xs font-medium shadow-md backdrop-blur-xs transition-colors duration-200 text-center ${pillBadgeClass}`}>
                                    {t(HINT_KEYS[hint])}
                                </span>
                            </div>
                        </div>
                    )}

                    {/* Solid cover while initializing so the uncropped camera never flashes before settling */}
                    {!isScanning && !error && (
                        <div className="absolute inset-0 flex items-center justify-center bg-black z-30">
                            <span className="loading loading-spinner loading-lg text-primary"></span>
                        </div>
                    )}
                </div>

                {/* Error Message */}
                {error && (
                    <div className="p-3 bg-error/20 text-error text-center text-sm">
                        <p>{error}</p>
                    </div>
                )}
            </div>
            <form method="dialog" className="modal-backdrop">
                <button onClick={handleClose}>close</button>
            </form>
        </dialog>
    );
};

export default BarcodeScannerModal;
