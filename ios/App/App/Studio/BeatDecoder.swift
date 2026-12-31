import AVFoundation

/// Decodes an audio file to raw interleaved float32 (little-endian) at the file's own rate, block by block.
enum BeatDecoder {
    struct Result { let url: URL; let rate: Double; let channels: Int; let frames: Int64 }
    enum Failure: Error { case empty, noMemory }

    /// The open file when it is a WAV file, else nil.
    static func wav(_ source: URL) -> FileHandle? {
        guard let file = try? FileHandle(forReadingFrom: source), let head = try? file.read(upToCount: 12), head.count == 12, head.suffix(4) == Data("WAVE".utf8) else { return nil }
        return file
    }

    /// `tell` hears 0..1 of the file, at most 50 times.
    static func decode(_ source: URL, to place: URL? = nil, tell: (Double) -> Void = { _ in }) throws -> Result {
        let file = try AVAudioFile(forReading: source, commonFormat: .pcmFormatFloat32, interleaved: true)
        let format = file.processingFormat
        let channels = Int(format.channelCount)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32_768) else { throw Failure.noMemory }

        let target = place ?? FileManager.default.temporaryDirectory.appendingPathComponent("beat-\(UUID().uuidString).raw")
        guard FileManager.default.createFile(atPath: target.path, contents: nil) else { throw CocoaError(.fileWriteUnknown) }
        var frames: Int64 = 0, told: Int64 = 0
        do {
            let output = try FileHandle(forWritingTo: target)
            defer { try? output.close() }
            while file.framePosition < file.length {
                try autoreleasepool {
                    try file.read(into: buffer)
                    let list = buffer.audioBufferList.pointee.mBuffers
                    if buffer.frameLength > 0, let data = list.mData {
                        let bytes = Int(buffer.frameLength) * channels * MemoryLayout<Float>.size
                        try output.write(contentsOf: UnsafeRawBufferPointer(start: data, count: bytes))
                    }
                }
                if buffer.frameLength == 0 { break }
                frames += Int64(buffer.frameLength)
                if file.framePosition * 50 / file.length > told { told = file.framePosition * 50 / file.length; tell(Double(file.framePosition) / Double(file.length)) }
            }
            guard frames > 0 else { throw Failure.empty }
        } catch {
            try? FileManager.default.removeItem(at: target)
            throw error
        }
        return Result(url: target, rate: format.sampleRate, channels: channels, frames: frames)
    }
}

enum AudioFiles {
    /// An AAC copy of a WAV file with the same name, in the temporary folder.
    static func m4a(_ source: URL) throws -> URL {
        let folder = FileManager.default.temporaryDirectory, name = source.deletingPathExtension().lastPathComponent
        // The file gets its name only when it is complete: another app can still read the one of the last export.
        let target = folder.appendingPathComponent(name).appendingPathExtension("m4a"), part = folder.appendingPathComponent(UUID().uuidString).appendingPathExtension("m4a")
        do {
            try encode(source, to: part)
            try? FileManager.default.removeItem(at: target)
            try FileManager.default.moveItem(at: part, to: target)
        } catch {
            try? FileManager.default.removeItem(at: part)
            throw error
        }
        return target
    }
    /// The file is complete when this returns: `output` closes there.
    private static func encode(_ source: URL, to target: URL) throws {
        let input = try AVAudioFile(forReading: source)
        let format = input.processingFormat
        let output = try AVAudioFile(forWriting: target, settings: [
            AVFormatIDKey: kAudioFormatMPEG4AAC, AVSampleRateKey: format.sampleRate,
            AVNumberOfChannelsKey: format.channelCount, AVEncoderBitRateKey: 256_000,
        ])
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: 32_768) else { throw BeatDecoder.Failure.noMemory }
        while input.framePosition < input.length {
            try input.read(into: buffer)
            if buffer.frameLength == 0 { break }
            try output.write(from: buffer)
        }
    }
}
