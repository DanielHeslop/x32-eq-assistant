package io.github.danielheslop.x32eq;

import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.util.Base64;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Minimal UDP link to the X32 (OSC on port 10023) for the web app.
 * One socket, one target. The web code builds and reads the OSC messages; this class only moves bytes.
 * The socket is pinned to the Wi-Fi network, because a desk router usually has no internet and
 * Android would otherwise send traffic over mobile data. Packets from any other address are ignored.
 */
@CapacitorPlugin(name = "X32Udp")
public class X32UdpPlugin extends Plugin {
    private volatile DatagramSocket socket;
    private volatile InetSocketAddress target;
    private volatile boolean running;
    private Thread receiver;
    private final ExecutorService sender = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void open(PluginCall call) {
        final String host = call.getString("host");
        final int port = call.getInt("port", 10023);
        if (host == null || host.isEmpty()) {
            call.reject("No desk IP address given");
            return;
        }
        closeSocket();
        new Thread(() -> {
            try {
                DatagramSocket s = new DatagramSocket();
                boolean onWifi = bindToWifi(s);
                s.setReceiveBufferSize(1 << 16);
                target = new InetSocketAddress(InetAddress.getByName(host), port);
                socket = s;
                running = true;
                receiver = new Thread(this::receiveLoop, "x32-udp-rx");
                receiver.start();
                JSObject r = new JSObject();
                r.put("boundToWifi", onWifi);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("Could not open a network connection: " + e.getMessage());
            }
        }, "x32-udp-open").start();
    }

    @PluginMethod
    public void send(PluginCall call) {
        final DatagramSocket s = socket;
        final InetSocketAddress t = target;
        final String data = call.getString("data");
        if (s == null || t == null || data == null) {
            call.reject("Not connected");
            return;
        }
        final byte[] bytes = Base64.decode(data, Base64.NO_WRAP);
        sender.execute(() -> {
            try {
                s.send(new DatagramPacket(bytes, bytes.length, t));
            } catch (Exception ignored) {
                // UDP: a lost packet shows up as a missing reply; the web code retries or reports it.
            }
        });
        call.resolve();
    }

    @PluginMethod
    public void close(PluginCall call) {
        closeSocket();
        call.resolve();
    }

    /** Keep the screen on while the analyser or Desk Listen is running. */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        final boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
        call.resolve();
    }

    private boolean bindToWifi(DatagramSocket s) {
        try {
            ConnectivityManager cm = getContext().getSystemService(ConnectivityManager.class);
            if (cm == null) return false;
            for (Network n : cm.getAllNetworks()) {
                NetworkCapabilities c = cm.getNetworkCapabilities(n);
                if (c != null && c.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) {
                    n.bindSocket(s);
                    return true;
                }
            }
        } catch (Exception ignored) {
            // Fall back to the default network.
        }
        return false;
    }

    private void receiveLoop() {
        byte[] buf = new byte[8192];
        while (running) {
            DatagramSocket s = socket;
            if (s == null) break;
            try {
                DatagramPacket p = new DatagramPacket(buf, buf.length);
                s.receive(p);
                InetSocketAddress t = target;
                if (t == null || !p.getAddress().equals(t.getAddress())) continue;
                JSObject ev = new JSObject();
                ev.put("data", Base64.encodeToString(p.getData(), p.getOffset(), p.getLength(), Base64.NO_WRAP));
                notifyListeners("packet", ev);
            } catch (Exception e) {
                if (!running) break;
            }
        }
    }

    private void closeSocket() {
        running = false;
        DatagramSocket s = socket;
        socket = null;
        target = null;
        if (s != null) s.close();
    }

    @Override
    protected void handleOnDestroy() {
        closeSocket();
        sender.shutdownNow();
        super.handleOnDestroy();
    }
}
