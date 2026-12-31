package id.kasirbuket.app;

import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothClass;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothSocket;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.provider.Settings;
import android.graphics.BitmapFactory;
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
import android.net.nsd.NsdManager;
import android.net.nsd.NsdServiceInfo;
import android.os.Build;
import android.util.Base64;
import android.view.WindowManager;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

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

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.Inet4Address;
import java.net.InetAddress;
import java.net.URL;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
                        o.put("type", d.getType()); // 1 klasik, 2 BLE saja, 3 keduanya
                        BluetoothClass kelas = d.getBluetoothClass();
                        o.put("printer", kelas != null && kelas.getMajorDeviceClass() == BluetoothClass.Device.Major.IMAGING);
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

    /** v1.32.2: layar Bluetooth Android, untuk memasangkan printer tanpa mencari menunya. */
    @PluginMethod
    public void openBluetoothSettings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_BLUETOOTH_SETTINGS));
            call.resolve();
        } catch (Exception e) {
            call.reject("Pengaturan Bluetooth tidak bisa dibuka: " + e.getMessage(), e);
        }
    }

    private static void tutup(BluetoothSocket s) {
        try { if (s != null) s.close(); } catch (Exception ignored) { }
    }

    /**
     * v1.32.2: tiga cara menyambung, dari yang baku: SPP aman, SPP tanpa enkripsi (sebagian printer murah), lalu kanal 1 langsung
     * (printer yang tidak mengumumkan layanan SPP). Percobaan yang habis waktu (> 8 detik) berarti printer tidak menjawab,
     * jadi cara lain tidak dicoba agar kasir tidak menunggu lama. `jejak` = alasan tiap percobaan, untuk pesan galat dan log.
     */
    private BluetoothSocket sambung(BluetoothDevice device, StringBuilder jejak) throws Exception {
        String[] nama = { "aman", "tanpa enkripsi", "kanal 1" };
        for (int cara = 0; cara < nama.length; cara++) {
            BluetoothSocket s = null;
            long mulai = System.currentTimeMillis();
            try {
                if (cara == 0) s = device.createRfcommSocketToServiceRecord(SPP_UUID);
                else if (cara == 1) s = device.createInsecureRfcommSocketToServiceRecord(SPP_UUID);
                else s = (BluetoothSocket) device.getClass().getMethod("createRfcommSocket", int.class).invoke(device, 1);
                s.connect();
                jejak.append(jejak.length() > 0 ? "; " : "").append(nama[cara]).append(": tersambung");
                return s;
            } catch (SecurityException e) {
                tutup(s);
                throw e;
            } catch (Exception e) {
                tutup(s);
                long lama = System.currentTimeMillis() - mulai;
                jejak.append(jejak.length() > 0 ? "; " : "").append(nama[cara]).append(": ").append(e.getMessage()).append(" (").append(lama).append(" ms)");
                if (lama > 8000) break;
                Thread.sleep(300); // beberapa HP butuh jeda sebelum menyambung lagi
            }
        }
        return null;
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
            StringBuilder jejak = new StringBuilder();
            try {
                BluetoothAdapter a = adapter();
                if (a == null) throw new Exception("Perangkat ini tidak punya Bluetooth");
                if (!a.isEnabled()) throw new Exception("Bluetooth HP mati. Nyalakan Bluetooth dulu.");
                BluetoothDevice device = a.getRemoteDevice(address);
                byte[] bytes = Base64.decode(data, Base64.DEFAULT);
                socket = sambung(device, jejak);
                if (socket == null) {
                    throw new Exception((device.getType() == BluetoothDevice.DEVICE_TYPE_LE
                        ? "Printer ini hanya memakai Bluetooth hemat daya (BLE), belum didukung."
                        : "Printer tidak menjawab. Pastikan printer menyala, dekat, dan tidak sedang tersambung ke HP atau tablet lain.")
                        + " [" + jejak + "]");
                }
                OutputStream out = socket.getOutputStream();
                int chunk = 512;
                for (int i = 0; i < bytes.length; i += chunk) {
                    out.write(bytes, i, Math.min(chunk, bytes.length - i));
                    out.flush();
                    Thread.sleep(20);
                }
                // koneksi ditutup setelah printer sempat menerima semua data (± 4 KB per detik), paling lama 3 detik
                Thread.sleep(Math.min(3000, 500 + bytes.length / 4));
                JSObject ret = new JSObject();
                ret.put("jejak", jejak.toString());
                ret.put("bytes", bytes.length);
                call.resolve(ret);
            } catch (SecurityException e) {
                call.reject("Izin Bluetooth belum diberikan. Aktifkan izin Perangkat Sekitar untuk Kasir Buket.", e);
            } catch (Exception e) {
                call.reject(e.getMessage() != null ? e.getMessage() : "Gagal cetak Bluetooth", e);
            } finally {
                tutup(socket);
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
     * v1.28: `images` = beberapa halaman (stiker papan A4).
     */
    @PluginMethod
    public void printImage(final PluginCall call) {
        final List<byte[]> halaman = new ArrayList<>();
        final String name = call.getString("name", "Kartu ucapan");
        final Double wIn = call.getDouble("widthMm", 55.0);
        final Double hIn = call.getDouble("heightMm", 91.0);
        final double wMm = wIn == null ? 55.0 : wIn;
        final double hMm = hIn == null ? 91.0 : hIn;
        if (wMm < 10 || hMm < 10 || wMm > 500 || hMm > 500) { call.reject("Ukuran kertas tidak valid"); return; }
        try {
            JSArray images = call.getArray("images");
            if (images != null) for (int n = 0; n < images.length(); n++) halaman.add(Base64.decode(images.getString(n), Base64.DEFAULT));
            else if (call.getString("data") != null) halaman.add(Base64.decode(call.getString("data"), Base64.DEFAULT));
            for (byte[] b : halaman) {
                BitmapFactory.Options cek = new BitmapFactory.Options();
                cek.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(b, 0, b.length, cek);
                if (cek.outWidth <= 0) { call.reject("Gambar tidak valid"); return; }
            }
        } catch (Exception e) {
            call.reject("Gambar tidak valid", e);
            return;
        }
        if (halaman.isEmpty()) { call.reject("Data gambar kosong"); return; }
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
                                .setPageCount(halaman.size())
                                .build();
                            callback.onLayoutFinished(info, true);
                        }

                        @Override
                        public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellationSignal, WriteResultCallback callback) {
                            PdfDocument doc = new PdfDocument();
                            try {
                                for (int n = 0; n < halaman.size(); n++) { // semua halaman ditulis; layanan cetak yang memilih rentangnya
                                    byte[] b = halaman.get(n);
                                    PdfDocument.Page page = doc.startPage(new PdfDocument.PageInfo.Builder(wPt, hPt, n + 1).create());
                                    page.getCanvas().drawBitmap(BitmapFactory.decodeByteArray(b, 0, b.length), null, new Rect(0, 0, wPt, hPt), new Paint(Paint.FILTER_BITMAP_FLAG));
                                    doc.finishPage(page);
                                }
                                FileOutputStream out = new FileOutputStream(destination.getFileDescriptor());
                                try {
                                    doc.writeTo(out);
                                } finally {
                                    out.close();
                                }
                                callback.onWriteFinished(new PageRange[] { PageRange.ALL_PAGES });
                            } catch (Exception | OutOfMemoryError e) {
                                callback.onWriteFailed(e.getMessage());
                            } finally {
                                doc.close();
                            }
                        }
                    };
                    PrintAttributes attrs = new PrintAttributes.Builder()
                        .setMediaSize(wMm == 210 && hMm == 297 ? PrintAttributes.MediaSize.ISO_A4 : new PrintAttributes.MediaSize("KB_KARTU", "Kartu " + Math.round(wMm) + " x " + Math.round(hMm) + " mm",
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

    // ---------- v1.28: cetak langsung ke printer WiFi (IPP), tanpa dialog ----------
    private final ExecutorService wifiQueue = Executors.newSingleThreadExecutor(); // terpisah dari antrean printer thermal

    /** Kirim pesan IPP (base64) lewat HTTP. Hanya ke alamat jaringan lokal; pengalihan tidak diikuti. */
    @PluginMethod
    public void httpPost(final PluginCall call) {
        final String target = call.getString("url", "");
        final String data = call.getString("data", "");
        final Integer t = call.getInt("timeout", 30000);
        final int timeout = Math.max(1000, Math.min(t == null ? 30000 : t, 120000));
        wifiQueue.execute(new Runnable() {
            @Override
            public void run() {
                HttpURLConnection c = null;
                try {
                    URL u = new URL(target);
                    InetAddress ip = InetAddress.getByName(u.getHost());
                    if (!"http".equals(u.getProtocol()) || !(ip.isSiteLocalAddress() || ip.isLinkLocalAddress())) { call.reject("Alamat printer harus di jaringan WiFi toko"); return; }
                    byte[] body = Base64.decode(data, Base64.DEFAULT);
                    c = (HttpURLConnection) u.openConnection();
                    c.setConnectTimeout(Math.min(timeout, 5000));
                    c.setReadTimeout(timeout);
                    c.setInstanceFollowRedirects(false);
                    c.setRequestMethod("POST");
                    c.setDoOutput(true);
                    c.setFixedLengthStreamingMode(body.length);
                    c.setRequestProperty("Content-Type", "application/ipp");
                    OutputStream out = c.getOutputStream();
                    out.write(body);
                    out.close();
                    int status = c.getResponseCode();
                    ByteArrayOutputStream res = new ByteArrayOutputStream();
                    InputStream in = status < 400 ? c.getInputStream() : c.getErrorStream();
                    if (in != null) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = in.read(buf)) > 0 && res.size() < 1048576) res.write(buf, 0, n);
                        in.close();
                    }
                    JSObject ret = new JSObject();
                    ret.put("status", status);
                    ret.put("data", Base64.encodeToString(res.toByteArray(), Base64.NO_WRAP));
                    call.resolve(ret);
                } catch (Exception e) {
                    call.reject("Printer tidak menjawab: " + e.getMessage(), e);
                } finally {
                    if (c != null) c.disconnect();
                }
            }
        });
    }

    private static String ipv4(NsdServiceInfo i) {
        if (Build.VERSION.SDK_INT >= 34) for (InetAddress a : i.getHostAddresses()) if (a instanceof Inet4Address) return a.getHostAddress();
        return i.getHost() instanceof Inet4Address ? i.getHost().getHostAddress() : null;
    }

    /** Cari printer WiFi lewat mDNS (_ipp._tcp) selama `ms`. Penerjemahan alamat dilakukan satu per satu (batasan NsdManager). */
    @PluginMethod
    public void discoverPrinters(final PluginCall call) {
        final NsdManager nsd = (NsdManager) getContext().getSystemService(Context.NSD_SERVICE);
        if (nsd == null) { call.reject("Pencarian printer tidak tersedia di perangkat ini"); return; }
        final Integer t = call.getInt("ms", 5000);
        final int ms = Math.max(1000, Math.min(t == null ? 5000 : t, 15000));
        final Handler h = new Handler(Looper.getMainLooper());
        final JSArray hasil = new JSArray();
        final ArrayDeque<NsdServiceInfo> antre = new ArrayDeque<>();
        final boolean[] st = { false, false }; // [0] sedang menerjemahkan, [1] selesai; hanya disentuh di utas utama
        final Runnable[] lanjut = new Runnable[1];
        lanjut[0] = new Runnable() {
            @Override
            public void run() {
                if (st[0] || st[1] || antre.isEmpty()) return;
                st[0] = true;
                nsd.resolveService(antre.poll(), new NsdManager.ResolveListener() {
                    @Override public void onResolveFailed(NsdServiceInfo i, int code) { h.post(new Runnable() { @Override public void run() { st[0] = false; lanjut[0].run(); } }); }

                    @Override
                    public void onServiceResolved(final NsdServiceInfo i) {
                        h.post(new Runnable() {
                            @Override
                            public void run() {
                                st[0] = false;
                                String host = ipv4(i);
                                if (!st[1] && host != null) {
                                    byte[] rp = i.getAttributes().get("rp");
                                    JSObject o = new JSObject();
                                    o.put("name", i.getServiceName());
                                    o.put("host", host);
                                    o.put("port", i.getPort());
                                    o.put("path", rp == null || rp.length == 0 ? "ipp/print" : new String(rp));
                                    hasil.put(o);
                                }
                                lanjut[0].run();
                            }
                        });
                    }
                });
            }
        };
        final NsdManager.DiscoveryListener cari = new NsdManager.DiscoveryListener() {
            @Override public void onStartDiscoveryFailed(String type, final int code) { h.post(new Runnable() { @Override public void run() { if (!st[1]) { st[1] = true; call.reject("Pencarian printer gagal (kode " + code + ")"); } } }); }
            @Override public void onStopDiscoveryFailed(String type, int code) { }
            @Override public void onDiscoveryStarted(String type) { }
            @Override public void onDiscoveryStopped(String type) { }
            @Override public void onServiceLost(NsdServiceInfo i) { }
            @Override public void onServiceFound(final NsdServiceInfo i) { h.post(new Runnable() { @Override public void run() { antre.add(i); lanjut[0].run(); } }); }
        };
        try {
            nsd.discoverServices("_ipp._tcp", NsdManager.PROTOCOL_DNS_SD, cari);
        } catch (Exception e) {
            call.reject("Pencarian printer gagal: " + e.getMessage(), e);
            return;
        }
        h.postDelayed(new Runnable() {
            @Override
            public void run() {
                if (st[1]) return;
                st[1] = true;
                try { nsd.stopServiceDiscovery(cari); } catch (Exception ignored) { /* sudah berhenti */ }
                JSObject ret = new JSObject();
                ret.put("printers", hasil);
                call.resolve(ret);
            }
        }, ms);
    }

    // ---------- v1.17: titik pin dari link Google Maps ----------
    // Link tempat (maps.app.goo.gl → /maps/place/<alamat>/data=…) tidak memuat koordinat; pin baru ditulis ke URL
    // oleh JavaScript Google setelah halaman berjalan. Server tidak menjalankan JavaScript, jadi di APK link dibuka
    // di WebView tersembunyi dan URL-nya dipantau sampai memuat !3d<lat>!4d<lng>.
    private static final Pattern PIN = Pattern.compile("!3d(-?\\d{1,2}\\.\\d+)!4d(-?\\d{1,3}\\.\\d+)");
    private static final Pattern START_HOST = Pattern.compile("^(maps\\.app\\.goo\\.gl|goo\\.gl|g\\.co|((maps|www)\\.)?google\\.(com|co\\.id|com\\.[a-z]{2}|co\\.[a-z]{2}|[a-z]{2}))$", Pattern.CASE_INSENSITIVE);
    private static final Pattern NAV_HOST = Pattern.compile("(^|\\.)(google\\.[a-z.]+|goo\\.gl|g\\.co|gstatic\\.com)$", Pattern.CASE_INSENSITIVE);
    private static final String DESKTOP_UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

    private static double[] pinOf(String url) {
        if (url == null) return null;
        String u = url;
        try { u = java.net.URLDecoder.decode(url, "UTF-8"); } catch (Exception ignored) { /* pakai apa adanya */ }
        Matcher m = PIN.matcher(u);
        if (!m.find()) return null;
        double lat = Double.parseDouble(m.group(1)), lng = Double.parseDouble(m.group(2));
        if (lat < -90 || lat > 90 || lng < -180 || lng > 180) return null;
        return new double[] { lat, lng };
    }

    @PluginMethod
    public void resolveMapsUrl(final PluginCall call) {
        final String url = call.getString("url", "");
        Integer t = call.getInt("timeoutMs", 15000);
        final int timeout = Math.max(3000, Math.min(30000, t == null ? 15000 : t));
        final Uri start = Uri.parse(url == null ? "" : url.trim());
        final String scheme = start.getScheme();
        if (start.getHost() == null || !("https".equals(scheme) || "http".equals(scheme)) || !START_HOST.matcher(start.getHost()).matches()) {
            call.reject("Hanya link Google Maps yang didukung");
            return;
        }
        final double[] direct = pinOf(start.toString());
        if (direct != null) { call.resolve(pinResult(direct, start.toString())); return; }
        final Activity act = getActivity();
        if (act == null) { call.reject("Aplikasi tidak aktif"); return; }
        act.runOnUiThread(new Runnable() {
            @Override
            public void run() {
                final ViewGroup root = (ViewGroup) act.findViewById(android.R.id.content);
                final WebView wv = new WebView(act);
                final Handler h = new Handler(Looper.getMainLooper());
                final boolean[] done = { false };
                final Runnable[] poll = new Runnable[1];
                final Runnable cleanup = new Runnable() {
                    @Override
                    public void run() {
                        h.removeCallbacksAndMessages(null);
                        try { wv.stopLoading(); } catch (Exception ignored) { }
                        try { if (root != null) root.removeView(wv); } catch (Exception ignored) { }
                        try { wv.destroy(); } catch (Exception ignored) { }
                    }
                };
                final UrlCheck check = new UrlCheck() {
                    @Override
                    public void accept(String current) {
                        if (done[0]) return;
                        double[] p = pinOf(current);
                        if (p == null) return;
                        done[0] = true;
                        cleanup.run();
                        call.resolve(pinResult(p, current));
                    }
                };
                WebSettings s = wv.getSettings();
                s.setJavaScriptEnabled(true);
                s.setDomStorageEnabled(true);
                s.setUserAgentString(DESKTOP_UA);
                wv.setAlpha(0f);
                wv.setClickable(false);
                wv.setFocusable(false);
                wv.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
                wv.setWebViewClient(new WebViewClient() {
                    @Override
                    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                        Uri u = req.getUrl();
                        String sc = u.getScheme();
                        // intent://, comgooglemaps:// dll. tidak dibuka (jangan lempar pengguna ke aplikasi lain)
                        if (!("https".equals(sc) || "http".equals(sc)) || u.getHost() == null || !NAV_HOST.matcher(u.getHost()).find()) return true;
                        check.accept(u.toString());
                        return false;
                    }
                    @Override
                    public void doUpdateVisitedHistory(WebView view, String current, boolean isReload) {
                        check.accept(current);
                    }
                    @Override
                    public void onPageFinished(WebView view, String current) {
                        check.accept(current);
                    }
                });
                if (root != null) root.addView(wv, 0, new ViewGroup.LayoutParams(720, 1280));
                poll[0] = new Runnable() {
                    @Override
                    public void run() {
                        if (done[0]) return;
                        check.accept(wv.getUrl());
                        if (!done[0]) h.postDelayed(poll[0], 400);
                    }
                };
                h.postDelayed(poll[0], 400);
                h.postDelayed(new Runnable() {
                    @Override
                    public void run() {
                        if (done[0]) return;
                        done[0] = true;
                        cleanup.run();
                        call.reject("Titik pin tidak muncul dari link dalam " + (timeout / 1000) + " detik");
                    }
                }, timeout);
                wv.loadUrl(start.toString());
            }
        });
    }

    private interface UrlCheck { void accept(String url); }

    private static JSObject pinResult(double[] p, String url) {
        JSObject r = new JSObject();
        r.put("lat", p[0]);
        r.put("lng", p[1]);
        r.put("url", url);
        return r;
    }

    // ---------- v1.18: pembaruan APK dari dalam aplikasi ----------
    // Hanya mengunduh dari github.com (rilis repositori) beserta pengalihan ke penyimpanan GitHub. Sebelum layar Pasang
    // dibuka, berkas diperiksa: nama paket harus sama dengan aplikasi ini dan versinya sama dengan yang ditawarkan.
    // Android tetap meminta pengguna menekan "Pasang"; pemasangan diam-diam tidak mungkin tanpa MDM.
    private static final Pattern APK_HOST = Pattern.compile("^(github\\.com|objects\\.githubusercontent\\.com|release-assets\\.githubusercontent\\.com|[a-z0-9-]+\\.githubusercontent\\.com)$", Pattern.CASE_INSENSITIVE);
    private volatile boolean updating = false;
    private final ExecutorService updateQueue = Executors.newSingleThreadExecutor(); // terpisah dari antrean cetak

    @PluginMethod
    public void installApk(final PluginCall call) {
        final String url = call.getString("url", "");
        final String version = call.getString("version", "");
        Uri u = Uri.parse(url == null ? "" : url);
        if (!"https".equals(u.getScheme()) || u.getHost() == null || !"github.com".equalsIgnoreCase(u.getHost())) {
            call.reject("Tautan APK harus dari github.com");
            return;
        }
        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
            try {
                Intent i = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(i);
            } catch (Exception ignored) { /* layar pengaturan tidak tersedia */ }
            call.reject("NEED_PERMISSION: izinkan Instal aplikasi tidak dikenal untuk Kasir Buket", "NEED_PERMISSION");
            return;
        }
        if (updating) { call.reject("Unduhan pembaruan sedang berjalan"); return; }
        updating = true;
        updateQueue.execute(new Runnable() {
            @Override
            public void run() {
                File dir = new File(getContext().getCacheDir(), "pembaruan");
                File apk = new File(dir, "kasir-buket-" + version.replaceAll("[^0-9.]", "") + ".apk");
                try {
                    if (!dir.exists() && !dir.mkdirs()) throw new Exception("Folder unduhan tidak dapat dibuat");
                    File[] old = dir.listFiles();
                    if (old != null) for (File f : old) f.delete();
                    download(url, apk);
                    PackageInfo info = getContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), 0);
                    if (info == null || !getContext().getPackageName().equals(info.packageName)) throw new Exception("Berkas unduhan bukan APK Kasir Buket");
                    if (version.length() > 0 && info.versionName != null && !version.equals(info.versionName)) throw new Exception("Versi APK " + info.versionName + " tidak sama dengan " + version);
                    final Uri content = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                    Intent i = new Intent(Intent.ACTION_VIEW);
                    i.setDataAndType(content, "application/vnd.android.package-archive");
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                    getContext().startActivity(i);
                    call.resolve();
                } catch (Exception e) {
                    apk.delete();
                    call.reject(e.getMessage() == null ? "Unduhan gagal" : e.getMessage());
                } finally {
                    updating = false;
                }
            }
        });
    }

    private void download(String start, File out) throws Exception {
        String current = start;
        for (int hop = 0; hop < 6; hop++) {
            URL u = new URL(current);
            if (!"https".equals(u.getProtocol()) || !APK_HOST.matcher(u.getHost()).matches()) throw new Exception("Pengalihan unduhan ke alamat tidak dikenal: " + u.getHost());
            HttpURLConnection c = (HttpURLConnection) u.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("User-Agent", "KasirBuket");
            int code = c.getResponseCode();
            if (code >= 300 && code < 400) {
                String loc = c.getHeaderField("Location");
                c.disconnect();
                if (loc == null) throw new Exception("Pengalihan tanpa alamat");
                current = new URL(u, loc).toString();
                continue;
            }
            if (code != 200) { c.disconnect(); throw new Exception("Server unduhan membalas " + code); }
            long total = c.getContentLengthLong();
            InputStream in = c.getInputStream();
            FileOutputStream fo = new FileOutputStream(out);
            try {
                byte[] buf = new byte[64 * 1024];
                long got = 0;
                int n, lastPct = -1;
                while ((n = in.read(buf)) > 0) {
                    fo.write(buf, 0, n);
                    got += n;
                    if (total > 0) {
                        int pct = (int) (got * 100 / total);
                        if (pct != lastPct && pct % 5 == 0) {
                            lastPct = pct;
                            JSObject ev = new JSObject();
                            ev.put("pct", pct);
                            notifyListeners("updateProgress", ev);
                        }
                    }
                }
                if (got < 1024 * 1024) throw new Exception("Berkas unduhan terlalu kecil (" + got + " byte)");
            } finally {
                try { fo.close(); } catch (Exception ignored) { }
                try { in.close(); } catch (Exception ignored) { }
                c.disconnect();
            }
            return;
        }
        throw new Exception("Terlalu banyak pengalihan unduhan");
    }
}
