package com.tiddlywiki.tiddlydesktop;

import android.database.Cursor;
import android.database.MatrixCursor;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract.Document;
import android.provider.DocumentsContract.Root;
import android.provider.DocumentsProvider;
import android.util.Base64;
import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** One picture that is nowhere on the phone. In Java, because the test app does not get Kotlin's library. */
public class Cloud extends DocumentsProvider {
    private static final String NAME = "aus der Wolke ü.png";
    private static final byte[] PICTURE = Base64.decode("iVBORw0KGgoAAAANSUhEUgAAAAcAAAAHCAIAAABLMMCEAAAADklEQVR42mNgGAWDEwAAAZQAAZ4k4esAAAAASUVORK5CYII=", Base64.DEFAULT);

    @Override public boolean onCreate() { return true; }
    @Override public Cursor queryRoots(String[] wanted) {
        MatrixCursor all = new MatrixCursor(new String[] {Root.COLUMN_ROOT_ID, Root.COLUMN_DOCUMENT_ID, Root.COLUMN_TITLE, Root.COLUMN_FLAGS, Root.COLUMN_ICON});
        all.addRow(new Object[] {"cloud", "all", "Testwolke", 0, android.R.drawable.ic_menu_upload});
        return all;
    }
    private MatrixCursor rows(boolean picture) {
        MatrixCursor rows = new MatrixCursor(new String[] {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME, Document.COLUMN_MIME_TYPE, Document.COLUMN_SIZE, Document.COLUMN_FLAGS, Document.COLUMN_LAST_MODIFIED});
        rows.addRow(picture ? new Object[] {"one", NAME, "image/png", PICTURE.length, 0, null} : new Object[] {"all", "Testwolke", Document.MIME_TYPE_DIR, null, 0, null});
        return rows;
    }
    @Override public Cursor queryDocument(String id, String[] wanted) { return rows(id.equals("one")); }
    @Override public Cursor queryChildDocuments(String parent, String[] wanted, String order) { return rows(true); }
    @Override public ParcelFileDescriptor openDocument(String id, String mode, CancellationSignal stop) throws FileNotFoundException {
        // One for each, as the page and the app may read it at the same time. It is gone when it is closed.
        File file = null;
        try {
            file = File.createTempFile("one", null, getContext().getCacheDir());
            try (FileOutputStream out = new FileOutputStream(file)) { out.write(PICTURE); }
            return ParcelFileDescriptor.open(file, ParcelFileDescriptor.MODE_READ_ONLY);
        } catch (IOException e) { throw new FileNotFoundException(e.toString()); } finally { if (file != null) file.delete(); }
    }
}
