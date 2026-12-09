import { CameraOff, Loader2, ScanBarcode } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

/** How often a frame is sent to the decoder. */
const SCAN_INTERVAL_MS = 120;
/**
 * The same code is ignored while it stays in front of the camera. It only
 * counts again after leaving the frame for this long, so holding an item
 * still adds it once, and showing it again adds one more.
 */
const SAME_CODE_COOLDOWN_MS = 1200;

const FORMATS = [
	"Code128",
	"Code39",
	"EAN-13",
	"EAN-8",
	"UPC-A",
	"UPC-E",
	"QRCode",
] as const;

/** Aiming guide drawn over the video (fraction of the frame). */
const GUIDE = { width: 0.5, height: 0.4 };

export type ScanFeedback = { kind: "success" | "error"; message: string };

type WebcamScannerProps = {
	/**
	 * Called once per scanned code. Returns the feedback shown over the
	 * video (and picks the beep tone).
	 */
	onScan: (code: string) => ScanFeedback;
	/** Instruction shown under the video. */
	hint?: string;
	className?: string;
};

type FrameReader = (video: HTMLVideoElement) => Promise<string | null>;

/**
 * Reads one video frame per call at the camera's full resolution, in the
 * decoder's most thorough mode and without shrinking the image first, so
 * small codes keep every pixel they have.
 */
async function createFrameReader(): Promise<FrameReader> {
	const [{ readBarcodes, prepareZXingModule }, { default: wasmUrl }] =
		await Promise.all([
			import("zxing-wasm/reader"),
			import("zxing-wasm/reader/zxing_reader.wasm?url"),
		]);
	// Serve the decoder from our own build instead of the default CDN.
	prepareZXingModule({
		overrides: {
			locateFile: (path: string, prefix: string) =>
				path.endsWith(".wasm") ? wasmUrl : prefix + path,
		},
	});

	const canvas = document.createElement("canvas");
	const context = canvas.getContext("2d", { willReadFrequently: true });
	if (!context) throw new Error("Não foi possível preparar o leitor.");

	return async (video) => {
		const videoWidth = video.videoWidth;
		const videoHeight = video.videoHeight;
		if (!videoWidth || !videoHeight) return null;

		canvas.width = videoWidth;
		canvas.height = videoHeight;
		context.drawImage(video, 0, 0, videoWidth, videoHeight);

		const results = await readBarcodes(
			context.getImageData(0, 0, videoWidth, videoHeight),
			{
				formats: [...FORMATS],
				tryHarder: true,
				tryDownscale: false,
				maxNumberOfSymbols: 1,
			},
		);
		return results.find((result) => result.isValid)?.text ?? null;
	};
}

type ZoomRange = { min: number; max: number; step: number };

let audioContext: AudioContext | null = null;

/**
 * One flat, steady tone, like a checkout scanner: square wave (loud and
 * cutting) with a tiny fade in/out so it doesn't click.
 */
function playTone(
	ctx: AudioContext,
	output: AudioNode,
	frequency: number,
	start: number,
	duration: number,
) {
	const oscillator = ctx.createOscillator();
	const gain = ctx.createGain();
	oscillator.type = "square";
	oscillator.frequency.setValueAtTime(frequency, start);
	gain.gain.setValueAtTime(0, start);
	gain.gain.linearRampToValueAtTime(1, start + 0.004);
	gain.gain.setValueAtTime(1, start + duration - 0.012);
	gain.gain.linearRampToValueAtTime(0, start + duration);
	oscillator.connect(gain).connect(output);
	oscillator.start(start);
	oscillator.stop(start + duration + 0.02);
}

/**
 * Success: the classic supermarket "BIP" — one short, high, loud tone.
 * Error: two low "bop-bop" tones, impossible to confuse with a good read.
 */
function beep(kind: ScanFeedback["kind"]) {
	try {
		audioContext ??= new AudioContext();
		const ctx = audioContext;
		if (ctx.state === "suspended") void ctx.resume();

		// Soften only the harshest harmonics, then push the level up.
		const filter = ctx.createBiquadFilter();
		filter.type = "lowpass";
		filter.frequency.value = 7000;
		const master = ctx.createGain();
		master.gain.value = 0.55;
		filter.connect(master).connect(ctx.destination);

		const now = ctx.currentTime + 0.005;
		if (kind === "success") {
			playTone(ctx, filter, 2400, now, 0.13);
		} else {
			playTone(ctx, filter, 380, now, 0.14);
			playTone(ctx, filter, 380, now + 0.2, 0.2);
		}
	} catch {
		// Sound is a nice-to-have; ignore browsers that block it.
	}
}

/**
 * Keeps the webcam open and reads barcodes continuously, without any key
 * press: each new code in front of the camera triggers `onScan` once.
 */
export function WebcamScanner({
	onScan,
	hint = "Passe a etiqueta na frente da câmera. Para somar mais 1 do mesmo item, tire e mostre de novo.",
	className,
}: WebcamScannerProps) {
	const videoRef = useRef<HTMLVideoElement>(null);
	const onScanRef = useRef(onScan);
	onScanRef.current = onScan;

	const [status, setStatus] = useState<"starting" | "running" | "error">(
		"starting",
	);
	const [errorMessage, setErrorMessage] = useState("");
	const [feedback, setFeedback] = useState<
		(ScanFeedback & { nonce: number }) | null
	>(null);
	const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
	const trackRef = useRef<MediaStreamTrack | null>(null);
	const [zoomRange, setZoomRange] = useState<ZoomRange | null>(null);
	const [zoom, setZoom] = useState(1);
	const [deviceId, setDeviceId] = useState<string>(() =>
		typeof window === "undefined"
			? ""
			: (window.localStorage.getItem("boxly:scanner-camera") ?? ""),
	);

	useEffect(() => {
		let cancelled = false;
		let stream: MediaStream | null = null;
		let timer: ReturnType<typeof setTimeout> | undefined;
		let lastCode = "";
		let lastSeenAt = 0;

		async function start() {
			setStatus("starting");
			try {
				if (!navigator.mediaDevices?.getUserMedia) {
					throw new Error(
						"Este navegador não permite acessar a câmera (é preciso abrir o Boxly em https ou localhost).",
					);
				}
				const [readFrame, mediaStream] = await Promise.all([
					createFrameReader(),
					navigator.mediaDevices.getUserMedia({
						audio: false,
						video: {
							...(deviceId ? { deviceId: { exact: deviceId } } : {}),
							// Highest resolution the camera gives: more pixels per bar.
							width: { ideal: 1920 },
							height: { ideal: 1080 },
						},
					}),
				]);
				stream = mediaStream;
				if (cancelled) return;

				// Use autofocus and optical/digital zoom when the camera has them
				// (most notebook webcams are fixed-focus and expose neither).
				const [track] = mediaStream.getVideoTracks();
				trackRef.current = track ?? null;
				const capabilities = (track?.getCapabilities?.() ?? {}) as {
					focusMode?: string[];
					zoom?: { min: number; max: number; step?: number };
				};
				if (capabilities.focusMode?.includes("continuous")) {
					track
						?.applyConstraints({
							advanced: [
								{ focusMode: "continuous" } as MediaTrackConstraintSet,
							],
						})
						.catch(() => {});
				}
				if (
					capabilities.zoom &&
					capabilities.zoom.max > capabilities.zoom.min
				) {
					setZoomRange({
						min: capabilities.zoom.min,
						max: capabilities.zoom.max,
						step: capabilities.zoom.step || 0.1,
					});
					setZoom(capabilities.zoom.min);
				} else {
					setZoomRange(null);
				}

				const video = videoRef.current;
				if (!video) return;
				video.srcObject = mediaStream;
				await video.play();

				const allDevices = await navigator.mediaDevices.enumerateDevices();
				if (cancelled) return;
				setDevices(allDevices.filter((device) => device.kind === "videoinput"));
				setStatus("running");

				const tick = async () => {
					if (cancelled) return;
					if (video.readyState >= 2) {
						try {
							const code = (await readFrame(video))?.trim();
							const now = performance.now();
							if (code) {
								const isRepeat =
									code === lastCode && now - lastSeenAt < SAME_CODE_COOLDOWN_MS;
								lastSeenAt = now;
								if (!isRepeat) {
									lastCode = code;
									const result = onScanRef.current(code);
									beep(result.kind);
									setFeedback((prev) => ({
										...result,
										nonce: (prev?.nonce ?? 0) + 1,
									}));
								}
							}
						} catch {
							// A single bad frame should not stop the loop.
						}
					}
					if (!cancelled) timer = setTimeout(tick, SCAN_INTERVAL_MS);
				};
				tick();
			} catch (error) {
				if (cancelled) return;
				const name = error instanceof DOMException ? error.name : "";
				setErrorMessage(
					name === "NotAllowedError"
						? "Acesso à câmera bloqueado. Libere a câmera para este site nas configurações do navegador."
						: name === "NotFoundError" || name === "OverconstrainedError"
							? "Nenhuma câmera encontrada."
							: error instanceof Error
								? error.message
								: "Não foi possível abrir a câmera.",
				);
				setStatus("error");
			}
		}

		start();

		return () => {
			cancelled = true;
			clearTimeout(timer);
			for (const track of stream?.getTracks() ?? []) track.stop();
		};
	}, [deviceId]);

	useEffect(() => {
		if (!feedback) return;
		const timeout = setTimeout(() => setFeedback(null), 1600);
		return () => clearTimeout(timeout);
	}, [feedback]);

	return (
		<div
			className={cn(
				"overflow-hidden rounded-lg border border-border/60 bg-card shadow-xs",
				className,
			)}
		>
			<div className="relative aspect-video bg-black">
				<video
					ref={videoRef}
					muted
					playsInline
					className="size-full -scale-x-100 object-cover"
				/>

				{status === "starting" ? (
					<div className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-white/80">
						<Loader2 className="size-4 animate-spin" />
						Abrindo câmera...
					</div>
				) : null}

				{status === "error" ? (
					<div className="absolute inset-0 flex flex-col items-center justify-center gap-2 px-6 text-center text-sm text-white/85">
						<CameraOff className="size-6" />
						{errorMessage}
					</div>
				) : null}

				{status === "running" ? (
					// Aiming guide: the reader scans the whole frame, this just helps aim.
					<div
						aria-hidden
						className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-md border-2 border-white/80 shadow-[0_0_0_9999px_rgb(0_0_0_/_0.25)]"
						style={{
							width: `${GUIDE.width * 100}%`,
							height: `${GUIDE.height * 100}%`,
						}}
					>
						<div className="absolute inset-x-2 top-1/2 h-px -translate-y-1/2 bg-red-500/80 shadow-[0_0_8px_rgb(239_68_68)]" />
					</div>
				) : null}

				{feedback ? (
					<div
						key={feedback.nonce}
						className={cn(
							"pointer-events-none absolute inset-0 flex items-end p-3 ring-4 ring-inset animate-in fade-in duration-150",
							feedback.kind === "success"
								? "bg-emerald-500/15 ring-emerald-500"
								: "bg-red-500/20 ring-red-500",
						)}
					>
						<span
							className={cn(
								"max-w-full truncate rounded-md px-2 py-1 text-xs font-medium text-white",
								feedback.kind === "success" ? "bg-emerald-600" : "bg-red-600",
							)}
						>
							{feedback.message}
						</span>
					</div>
				) : null}
			</div>

			<div className="flex items-center justify-between gap-2 px-3 py-2">
				<div className="min-w-0 space-y-0.5">
					<p className="flex items-center gap-1.5 text-xs text-muted-foreground">
						<ScanBarcode className="size-3.5 shrink-0" />
						{hint}
					</p>
					<p className="pl-5 text-[11px] text-muted-foreground/80">
						Código pequeno: coloque dentro do quadro, a uns 20–30 cm, com boa
						luz. Perto demais a webcam perde o foco.
					</p>
				</div>
				{zoomRange ? (
					<label className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
						Zoom
						<input
							type="range"
							min={zoomRange.min}
							max={zoomRange.max}
							step={zoomRange.step}
							value={zoom}
							onChange={(event) => {
								const value = Number(event.target.value);
								setZoom(value);
								trackRef.current
									?.applyConstraints({
										advanced: [{ zoom: value } as MediaTrackConstraintSet],
									})
									.catch(() => {});
							}}
							className="w-24"
						/>
					</label>
				) : null}
				{devices.length > 1 ? (
					<select
						aria-label="Câmera"
						value={deviceId}
						onChange={(event) => {
							setDeviceId(event.target.value);
							window.localStorage.setItem(
								"boxly:scanner-camera",
								event.target.value,
							);
						}}
						className="h-7 max-w-44 shrink-0 truncate rounded-md border border-border/60 bg-background px-1.5 text-xs"
					>
						<option value="">Câmera padrão</option>
						{devices.map((device, index) => (
							<option key={device.deviceId} value={device.deviceId}>
								{device.label || `Câmera ${index + 1}`}
							</option>
						))}
					</select>
				) : null}
			</div>
		</div>
	);
}
