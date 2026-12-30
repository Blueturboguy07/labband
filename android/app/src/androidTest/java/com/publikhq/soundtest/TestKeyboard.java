package com.publikhq.soundtest;

import android.media.midi.MidiDeviceService;
import android.media.midi.MidiReceiver;
import java.io.IOException;

/** A MIDI keyboard without a cable, in its own process: it sends what the test plays on it. Java, like TestFiles. */
public class TestKeyboard extends MidiDeviceService {
    @Override public MidiReceiver[] onGetInputPortReceivers() {
        return new MidiReceiver[] { new MidiReceiver() {
            @Override public void onSend(byte[] msg, int offset, int count, long timestamp) throws IOException {
                for (MidiReceiver r : getOutputPortReceivers()) r.send(msg, offset, count, timestamp);
            }
        } };
    }
}
