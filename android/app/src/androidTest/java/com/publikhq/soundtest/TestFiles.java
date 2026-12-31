package com.publikhq.soundtest;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.ParcelFileDescriptor;
import android.os.ProxyFileDescriptorCallback;
import android.os.storage.StorageManager;
import android.system.ErrnoException;
import android.system.OsConstants;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;

/**
 * Gives the files of assets/import like other apps do. The first part of the path is the way:
 * file = a real file, offset = a part of a bigger file, pipe = a stream without a length, gone = no such file, locked = no permission,
 * broken = the net goes away in the middle, lost = the same for a file and not a stream, like the apps of the clouds make it. Java, because Kotlin is only in the app and not in the test APK.
 */
public class TestFiles extends ContentProvider {
    @Override public boolean onCreate() { return true; }

    private void copy(String name, OutputStream to, long limit) throws IOException {
        try (InputStream from = getContext().getAssets().open("import/" + name)) {
            byte[] b = new byte[16384];
            for (int n; limit > 0 && (n = from.read(b, 0, (int) Math.min(b.length, limit))) > 0; limit -= n) to.write(b, 0, n);
        }
    }

    @Override public synchronized AssetFileDescriptor openAssetFile(Uri uri, String mode) throws FileNotFoundException {
        String way = uri.getPathSegments().get(0), name = uri.getLastPathSegment();
        if (way.equals("gone")) throw new FileNotFoundException("No content provider file");
        if (way.equals("locked")) throw new SecurityException("Permission Denial: reading");
        try {
            if (way.equals("file") || way.equals("offset")) {
                int pad = way.equals("offset") ? 5000 : 0;
                File f = new File(getContext().getCacheDir(), way + "-" + name);
                try (OutputStream to = new FileOutputStream(f)) { to.write(new byte[pad]); copy(name, to, Long.MAX_VALUE); to.write(new byte[pad]); }
                long length = f.length() - 2 * pad;
                ParcelFileDescriptor fd = ParcelFileDescriptor.open(f, ParcelFileDescriptor.MODE_READ_ONLY);
                f.delete();
                return new AssetFileDescriptor(fd, pad, pad == 0 ? AssetFileDescriptor.UNKNOWN_LENGTH : length);
            }
            if (way.equals("lost")) {
                long length = 0;
                try (InputStream from = getContext().getAssets().open("import/" + name)) { for (int n; (n = from.read(new byte[16384])) > 0;) length += n; }
                final long size = length;
                HandlerThread thread = new HandlerThread("lost");
                thread.start();
                return new AssetFileDescriptor(getContext().getSystemService(StorageManager.class).openProxyFileDescriptor(ParcelFileDescriptor.MODE_READ_ONLY, new ProxyFileDescriptorCallback() {
                    @Override public long onGetSize() { return size; }
                    @Override public int onRead(long at, int count, byte[] to) throws ErrnoException {
                        if (at + count > 8192) throw new ErrnoException("read", OsConstants.EIO);
                        try (InputStream from = getContext().getAssets().open("import/" + name)) { from.skip(at); return Math.max(0, from.read(to, 0, count)); } catch (IOException e) { throw new ErrnoException("read", OsConstants.EIO); }
                    }
                    @Override public void onRelease() { thread.quitSafely(); }
                }, new Handler(thread.getLooper())), 0, AssetFileDescriptor.UNKNOWN_LENGTH);
            }
            ParcelFileDescriptor[] ends = way.equals("broken") ? ParcelFileDescriptor.createReliablePipe() : ParcelFileDescriptor.createPipe();
            new Thread(() -> {
                try (OutputStream to = new ParcelFileDescriptor.AutoCloseOutputStream(ends[1])) {
                    copy(name, to, way.equals("broken") ? 4000 : Long.MAX_VALUE);
                    if (way.equals("broken")) ends[1].closeWithError("no internet");
                } catch (IOException e) { /* the reader went away */ }
            }).start();
            return new AssetFileDescriptor(ends[0], 0, AssetFileDescriptor.UNKNOWN_LENGTH);
        } catch (IOException e) { throw new FileNotFoundException(e.toString()); }
    }

    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException { return openAssetFile(uri, mode).getParcelFileDescriptor(); }
    @Override public Cursor query(Uri uri, String[] what, String where, String[] with, String order) {
        MatrixCursor c = new MatrixCursor(new String[] { "_display_name" });
        c.addRow(new Object[] { uri.getLastPathSegment() });
        return c;
    }
    @Override public String getType(Uri uri) { return "audio/*"; }
    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String where, String[] with) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String where, String[] with) { return 0; }
}
