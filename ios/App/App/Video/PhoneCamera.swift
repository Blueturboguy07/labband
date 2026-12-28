import AVFoundation
import UIKit

enum Facing: String { case front, back }

/// Where the pictures come from: the camera of the phone, or a drawn one in a test. All calls come from the queue of the plugin.
protocol FilmSource: AnyObject {
    /// `onPicture` runs here.
    var pictures: DispatchQueue { get }
    /// A picture and its time on the host clock.
    var onPicture: ((CMSampleBuffer, CMTime) -> Void)? { get set }
    /// The camera gives no more pictures: the `reason` of the event `ended`.
    var onLost: ((String) -> Void)? { get set }
    /// Main thread only.
    var layer: CALayer { get }
    var facing: Facing { get }
    var both: Bool { get }
    var flash: Bool { get }
    /// The wanted camera, or the other one when the phone does not have it.
    func use(_ wanted: Facing) throws
    func light(_ on: Bool) -> Bool
    func start() throws
    func stop()
}

/// The camera of the phone. It has no sound input, and it never changes the audio session of the app: the core records the sound.
final class PhoneCamera: NSObject, FilmSource, AVCaptureVideoDataOutputSampleBufferDelegate {
    let pictures = DispatchQueue(label: "camera.pictures", qos: .userInitiated)
    var onPicture: ((CMSampleBuffer, CMTime) -> Void)?
    var onLost: ((String) -> Void)?
    private(set) var facing = Facing.front
    private(set) var session = AVCaptureSession()
    private let output = AVCaptureVideoDataOutput()
    private var device: AVCaptureDevice?
    private lazy var preview: AVCaptureVideoPreviewLayer = {
        let layer = AVCaptureVideoPreviewLayer(session: session)
        layer.videoGravity = .resizeAspectFill
        return layer
    }()
    var layer: CALayer { preview }
    private var watching: [NSObjectProtocol] = []

    override init() {
        super.init()
        session.automaticallyConfiguresApplicationAudioSession = false
        output.alwaysDiscardsLateVideoFrames = false
        output.videoSettings = [kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange]
        output.setSampleBufferDelegate(self, queue: pictures)
        if session.canAddOutput(output) { session.addOutput(output) }
        let center = NotificationCenter.default
        watching.append(center.addObserver(forName: .AVCaptureSessionWasInterrupted, object: session, queue: nil) { [weak self] note in
            let reason = (note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int).flatMap(AVCaptureSession.InterruptionReason.init)
            switch reason {
            case .videoDeviceNotAvailableInBackground: self?.onLost?("background")
            case .videoDeviceNotAvailableDueToSystemPressure: self?.onLost?("heat")
            default: self?.onLost?("camera")
            }
        })
        watching.append(center.addObserver(forName: .AVCaptureSessionRuntimeError, object: session, queue: nil) { [weak self] note in
            NSLog("Camera: %@", "\(note.userInfo?[AVCaptureSessionErrorKey] ?? "")")
            self?.onLost?("camera")
        })
    }

    deinit { watching.forEach(NotificationCenter.default.removeObserver) }

    private static func find(_ facing: Facing) -> AVCaptureDevice? {
        .default(.builtInWideAngleCamera, for: .video, position: facing == .front ? .front : .back)
    }
    static var isThere: Bool { find(.front) != nil || find(.back) != nil }
    var both: Bool { Self.find(.front) != nil && Self.find(.back) != nil }
    var flash: Bool { device?.hasTorch == true }

    func use(_ wanted: Facing) throws {
        let other: Facing = wanted == .front ? .back : .front
        let real = Self.find(wanted) != nil ? wanted : other
        guard let next = Self.find(real) else { throw CameraFault.noCamera }
        if next == device { return }
        _ = light(false)
        let input = try AVCaptureDeviceInput(device: next)
        session.beginConfiguration()
        defer { session.commitConfiguration() }
        let old = session.inputs
        old.forEach(session.removeInput)
        session.sessionPreset = .high // each camera has it, so a new camera always fits
        guard session.canAddInput(input) else {
            old.forEach { if session.canAddInput($0) { session.addInput($0) } }
            throw CameraFault.cameraFailed
        }
        session.addInput(input)
        if session.canSetSessionPreset(.hd1280x720) { session.sessionPreset = .hd1280x720 }
        (device, facing) = (next, real)
        // The film looks like the picture on the page: upright, and the front camera is a mirror.
        if let line = output.connection(with: .video) {
            if #available(iOS 17.0, *) {
                if line.isVideoRotationAngleSupported(90) { line.videoRotationAngle = 90 }
            } else if line.isVideoOrientationSupported { line.videoOrientation = .portrait }
            if line.isVideoMirroringSupported {
                line.automaticallyAdjustsVideoMirroring = false
                line.isVideoMirrored = real == .front
            }
        }
        // 30 pictures in 1 s, also in a dark room.
        let pace = CMTime(value: 1, timescale: 30)
        if next.activeFormat.videoSupportedFrameRateRanges.contains(where: { $0.minFrameRate <= 30 && $0.maxFrameRate >= 30 }), (try? next.lockForConfiguration()) != nil {
            next.activeVideoMinFrameDuration = pace
            next.activeVideoMaxFrameDuration = pace
            next.unlockForConfiguration()
        }
    }

    func light(_ on: Bool) -> Bool {
        guard let device, device.hasTorch, (try? device.lockForConfiguration()) != nil else { return false }
        defer { device.unlockForConfiguration() }
        guard on else { device.torchMode = .off; return false }
        guard device.isTorchAvailable else { return false } // too hot
        return (try? device.setTorchModeOn(level: AVCaptureDevice.maxAvailableTorchLevel)) != nil
    }

    func start() throws {
        if !session.isRunning { session.startRunning() }
        guard session.isRunning || session.isInterrupted else { throw CameraFault.cameraFailed }
    }

    func stop() {
        _ = light(false)
        if session.isRunning { session.stopRunning() }
    }

    func captureOutput(_ output: AVCaptureOutput, didOutput sample: CMSampleBuffer, from connection: AVCaptureConnection) {
        let own = sample.presentationTimeStamp, host = CMClockGetHostTimeClock()
        onPicture?(sample, session.synchronizationClock.map { CMSyncConvertTime(own, from: $0, to: host) } ?? own)
    }
}
