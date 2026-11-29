package id.kasirbuket.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Rect;
import android.graphics.pdf.PdfDocument;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import android.view.WindowManager;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Cetak mentah (ESC/POS) ke printer thermal:
 *  - Bluetooth Classic SPP (printer yang sudah dipasangkan/paired di pengaturan Bluetooth Android)
 *  - TCP port 9100 (printer WiFi/LAN)
 * Data dikirim dari JavaScript sebagai base64. Semua pencetakan diantrikan satu per satu.
 * v1.11: keepAwake (layar tetap menyala untuk Mode Stasiun cetak) dan shareImage (bagikan gambar rincian pesanan
 * ke WhatsApp/aplikasi lain lewat lembar bagikan Android; berkas ditaruh di cache dan dibagikan via FileProvider).
 */
@CapacitorPlugin(
    name = "ThermalPrinter",
    permissions = {
        @Permission(alias = "bluetooth", strings = { "android.permission.BLUETOOTH_CONNECT" })
    }
)
public class ThermalPrinterPlugin extends Plugin {

    private static final UUID SPP_UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB");
    private final ExecutorService queue = Executors.newSingleThreadExecutor();

    private boolean needsBtPermission() {
        return Build.VERSION.SDK_INT >= 31 && getPermissionState("bluetooth") != PermissionState.GRANTED;
    }

    private BluetoothAdapter adapter() {
        BluetoothManager m = (BluetoothManager) getContext().getSystemService(Context.BLUETOOTH_SERVICE);
        return m != null ? m.getAdapter() : null;
    }

    @PluginMethod
    public void listPaired(PluginCall call) {
        if (needsBtPermission()) {
            requestPermissionForAlias("bluetooth", call, "btPermissionCallback");
            return;
        }
        doListPaired(call);
    }

    @PluginMethod
    public void printBluetooth(PluginCall call) {
        if (needsBtPermission()) {
            requestPermissionForAlias("bluetooth", call, "btPermissionCallback");
            return;
        }
        doPrintBluetooth(call);
    }

    @PermissionCallback
    private void btPermissionCallback(PluginCall call) {
        if (needsBtPermission()) {
            call.reject("Izin Bluetooth ditolak. Aktifkan izin Perangkat Sekitar untuk Kasir Buket.");
            return;
        }
        if ("listPaired".equals(call.getMethodName())) {
            doListPaired(call);
        } else {
            doPrintBluetooth(call);
        }
    }

    private void doListPaired(PluginCall call) {
        try {
            BluetoothAdapter a = adapter();
            JSArray arr = new JSArray();
            if (a != null && a.isEnabled()) {
                Set<BluetoothDevice> bonded = a.getBondedDevices();
                if (bonded != null) {
                    for (BluetoothDevice d : bonded) {
                        JSObject o = new JSObject();
                        String name = d.getName();
                        o.put("name", name != null ? name : "(tanpa nama)");
                        o.put("address", d.getAddress());
                        arr.put(o);
                    }
                }
            }
            JSObject ret = new JSObject();
            ret.put("devices", arr);
            ret.put("enabled", a != null && a.isEnabled());
            call.resolve(ret);
        } catch (SecurityException e) {
            call.reject("Izin Bluetooth belum diberikan", e);
        } catch (Exception e) {
            call.reject("Gagal membaca perangkat Bluetooth: " + e.getMessage(), e);
        }
    }

    private void doPrintBluetooth(final PluginCall call) {
        final String address = call.getString("address");
        final String data = call.getString("data");
        if (address == null || data == null) {
            call.reject("Alamat printer dan data wajib diisi");
            return;
        }
        queue.execute(() -> {
            BluetoothSocket socket = null;
            try {
                BluetoothAdapter a = adapter();
                if (a == null) throw new Exception("Perangkat ini tidak punya Bluetooth");
                if (!a.isEnabled()) throw new Exception("Bluetooth mati. Nyalakan Bluetooth dulu.");
                BluetoothDevice device = a.getRemoteDevice(address);
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                try {
                    socket = device.createRfcommSocketToServiceRecord(SPP_UUID);
                    socket.connect();
                } catch (Exception first) {
                    // sebagian printer murah hanya menerima koneksi insecure
                    try { if (socket != null) socket.close(); } catch (Exception ignored) { }
                    socket = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                    socket.connect();
                }
                OutputStream out = socket.getOutputStream();
                int chunk = 512;
                for (int i = 0; i < bytes.length; i += chunk) {
                    out.write(bytes, i, Math.min(chunk, bytes.length - i));
                    out.flush();
                    Thread.sleep(20);
                }
                Thread.sleep(300); // beri waktu buffer printer sebelum koneksi ditutup
                call.resolve();
            } catch (SecurityException e) {
                call.reject("Izin Bluetooth belum diberikan", e);
            } catch (Exception e) {
                call.reject("Gagal cetak Bluetooth: " + e.getMessage(), e);
            } finally {
                try { if (socket != null) socket.close(); } catch (Exception ignored) { }
            }
        });
    }

    @PluginMethod
    public void printTcp(final PluginCall call) {
        final String host = call.getString("host");
        final Integer port = call.getInt("port", 9100);
        final Integer timeout = call.getInt("timeout", 5000);
        final String data = call.getString("data");
        if (host == null || data == null) {
            call.reject("Alamat IP printer dan data wajib diisi");
            return;
        }
        queue.execute(() -> {
            Socket socket = new Socket();
            try {
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                socket.connect(new InetSocketAddress(host, port), timeout);
                socket.setSoTimeout(timeout);
                OutputStream out = socket.getOutputStream();
                out.write(bytes);
                out.flush();
                Thread.sleep(150);
                call.resolve();
            } catch (Exception e) {
                call.reject("Gagal cetak ke " + host + ":" + port + " (" + e.getMessage() + ")", e);
            } finally {
                try { socket.close(); } catch (Exception ignored) { }
            }
        });
    }

    @PluginMethod
    public void keepAwake(final PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", true));
        final Activity act = getActivity();
        if (act == null) {
            call.reject("Aktivitas tidak tersedia");
            return;
        }
        act.runOnUiThread(() -> {
            if (on) act.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else act.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @PluginMethod
    public void shareImage(final PluginCall call) {
        final String data = call.getString("data");
        String name = call.getString("name", "rincian.png");
        final String text = call.getString("text", "");
        if (data == null) {
            call.reject("Data gambar kosong");
            return;
        }
        if (!name.matches("[A-Za-z0-9._-]{1,80}")) name = "rincian.png";
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            File dir = new File(getContext().getCacheDir(), "bagikan");
            if (!dir.exists() && !dir.mkdirs()) throw new Exception("Folder cache tidak bisa dibuat");
            File file = new File(dir, name);
            try (FileOutputStream fo = new FileOutputStream(file)) {
                fo.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            // v1.13: juga berkas non-gambar (template daftar harga .xlsx, log server .log)
            send.setType(name.endsWith(".jpg") ? "image/jpeg"
                : name.endsWith(".xlsx") ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                : name.endsWith(".log") || name.endsWith(".txt") ? "text/plain" : "image/png");
            send.putExtra(Intent.EXTRA_STREAM, uri);
            if (text != null && !text.isEmpty()) send.putExtra(Intent.EXTRA_TEXT, text);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Bagikan rincian");
            chooser.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Activity act = getActivity();
            if (act != null) act.startActivity(chooser);
            else {
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(chooser);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Gagal membagikan gambar: " + e.getMessage(), e);
        }
    }

    /**
     * v1.14: cetak satu gambar (base64 PNG/JPG) sebagai satu halaman PDF berukuran widthMm × heightMm lewat layanan
     * cetak Android (printer WiFi/Mopria, plugin pabrik printer, atau "Simpan sebagai PDF"). Dipakai kartu ucapan 55 × 91 mm.
     * Hanya API framework (android.print, android.graphics.pdf), tanpa dependensi tambahan.
     */
    @PluginMethod
    public void printImage(final PluginCall call) {
        final String data = call.getString("data");
        final String name = call.getString("name", "Kartu ucapan");
        final Double wIn = call.getDouble("widthMm", 55.0);
        final Double hIn = call.getDouble("heightMm", 91.0);
        final double wMm = wIn == null ? 55.0 : wIn;
        final double hMm = hIn == null ? 91.0 : hIn;
        if (data == null || data.isEmpty()) { call.reject("Data gambar kosong"); return; }
        if (wMm < 10 || hMm < 10 || wMm > 500 || hMm > 500) { call.reject("Ukuran kertas tidak valid"); return; }
        final Bitmap bmp;
        try {
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        } catch (Exception e) {
            call.reject("Gambar tidak valid", e);
            return;
        }
        if (bmp == null) { call.reject("Gambar tidak valid"); return; }
        final Activity act = getActivity();
        if (act == null) { call.reject("Aplikasi tidak aktif"); return; }
        final int wPt = (int) Math.round(wMm / 25.4 * 72.0);
        final int hPt = (int) Math.round(hMm / 25.4 * 72.0);
        final String jobName = name.replaceAll("[^A-Za-z0-9 _-]", "").trim().isEmpty() ? "Kartu ucapan" : name.replaceAll("[^A-Za-z0-9 _-]", "").trim();
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                try {
                    PrintManager pm = (PrintManager) act.getSystemService(Context.PRINT_SERVICE);
                    if (pm == null) { call.reject("Layanan cetak Android tidak tersedia"); return; }
                    PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                        @Override
                        public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes, CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
                            if (cancellationSignal.isCanceled()) { callback.onLayoutCancelled(); return; }
                            PrintDocumentInfo info = new PrintDocumentInfo.Builder(jobName.replace(' ', '-') + ".pdf")
                                .setContentType(PrintDocumentInfo.CONTENT_TYPE_PHOTO)
                                .setPageCount(1)
                                .build();
                            callback.onLayoutFinished(info, true);
                        }

                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellationSignal, WriteResultCallback callback) {
                            PdfDocument doc = new PdfDocument();
                            try {
                                PdfDocument.Page page = doc.startPage(new PdfDocument.PageInfo.Builder(wPt, hPt, 1).create());
                                Canvas canvas = page.getCanvas();
                                canvas.drawBitmap(bmp, null, new Rect(0, 0, wPt, hPt), new Paint(Paint.FILTER_BITMAP_FLAG));
                                doc.finishPage(page);
                                FileOutputStream out = new FileOutputStream(destination.getFileDescriptor());
                                try {
                                    doc.writeTo(out);
                                } finally {
                                    out.close();
                                }
                                callback.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
                            } catch (Exception e) {
                                callback.onWriteFailed(e.getMessage());
                            } finally {
                                doc.close();
                            }
                        }
                    };
                    PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(new PrintAttributes.MediaSize("KB_KARTU", "Kartu " + Math.round(wMm) + " x " + Math.round(hMm) + " mm",
                            (int) Math.round(wMm / 25.4 * 1000.0), (int) Math.round(hMm / 25.4 * 1000.0)))
                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                        .setColorMode(PrintAttributes.COLOR_MODE_COLOR)
                        .build();
                    pm.print(jobName, adapter, attrs);
                    call.resolve();
                } catch (Exception e) {
                    call.reject("Gagal membuka dialog cetak: " + e.getMessage(), e);
                }
            }
        });
    }
}
