package app.ramaloya.gpscamera;

import android.Manifest;
import android.app.Activity;
import android.content.*;
import android.content.pm.PackageManager;
import android.hardware.*;
import android.location.*;
import android.location.altitude.AltitudeConverter;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.WindowManager;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.JSONObject;

/** Shows the camera page from the APK and gives it the phone's GPS, address finder and gallery. */
public class MainActivity extends Activity implements LocationListener {
  static final String HOST = "appassets.androidplatform.net", ORIGIN = "https://" + HOST;
  WebView web;
  LocationManager locations;
  PermissionRequest waiting;
  final ExecutorService work = Executors.newSingleThreadExecutor(), altitudeWork = Executors.newSingleThreadExecutor(),
      saveWork = Executors.newSingleThreadExecutor(); // never waits for an address lookup
  Location best;
  boolean listening;
  double nmeaAltitude; long nmeaTime = -1;
  Object converter;

  @Override protected void onCreate(Bundle state) {
    super.onCreate(state);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    locations = (LocationManager) getSystemService(LOCATION_SERVICE);
    // Only test builds (build.sh with DEBUG=1) can be inspected from a computer.
    WebView.setWebContentsDebuggingEnabled((getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
    web = new WebView(this);
    web.setBackgroundColor(0xff101312);
    setContentView(web);
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setTextZoom(100);
    s.setUserAgentString(s.getUserAgentString() + " RamaloyaGPSCamera/1.0");
    web.addJavascriptInterface(new Bridge(), "GPSNative");
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        return !HOST.equals(r.getUrl().getHost());
      }
      @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
        return HOST.equals(r.getUrl().getHost()) ? asset(r.getUrl().getPath()) : null;
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      // Replaces the big play symbol Android shows before the camera's first picture.
      @Override public android.graphics.Bitmap getDefaultVideoPoster() {
        return android.graphics.Bitmap.createBitmap(1, 1, android.graphics.Bitmap.Config.ARGB_8888);
      }
      @Override public void onPermissionRequest(PermissionRequest r) {
        boolean ours = HOST.equals(r.getOrigin().getHost())
            && Arrays.equals(r.getResources(), new String[] {PermissionRequest.RESOURCE_VIDEO_CAPTURE});
        if (!ours) { r.deny(); return; }
        if (has(Manifest.permission.CAMERA)) { r.grant(r.getResources()); return; }
        waiting = r;
        requestPermissions(new String[] {Manifest.permission.CAMERA}, 2);
      }
    });
    List<String> need = new ArrayList<>();
    for (String p : new String[] {Manifest.permission.CAMERA, Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION})
      if (!has(p)) need.add(p);
    if (Build.VERSION.SDK_INT < 29 && !has(Manifest.permission.WRITE_EXTERNAL_STORAGE)) need.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
    if (need.isEmpty()) load(); else requestPermissions(need.toArray(new String[0]), 1);
  }

  void load() { web.loadUrl(ORIGIN + "/index.html"); }

  boolean has(String p) { return checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED; }

  @Override public void onRequestPermissionsResult(int code, String[] names, int[] results) {
    if (code == 1) load();
    if (code == 2 && waiting != null) {
      if (has(Manifest.permission.CAMERA)) waiting.grant(waiting.getResources()); else waiting.deny();
      waiting = null;
    }
  }

  WebResourceResponse asset(String path) {
    String name = path == null || path.length() < 2 ? "index.html" : path.substring(1);
    String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
        : name.endsWith(".css") ? "text/css" : name.endsWith(".png") ? "image/png" : "application/octet-stream";
    try { return new WebResourceResponse(type, "utf-8", getAssets().open(name)); }
    catch (IOException e) {
      return new WebResourceResponse("text/plain", "utf-8", 404, "Not Found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }
  }

  /** Calls window.__native(kind, data) in the page. */
  void send(String kind, JSONObject data) {
    runOnUiThread(() -> { if (web != null) web.evaluateJavascript("window.__native&&__native('" + kind + "'," + data + ")", null); });
  }
  void status(String state) {
    try { send("gps", new JSONObject().put("state", state)); } catch (Exception ignored) { }
  }

  // ---------- location ----------
  final OnNmeaMessageListener nmea = (message, time) -> {
    // The GGA sentence carries height above sea level.
    if (message == null || message.length() < 6 || !message.startsWith("GGA", 3)) return;
    String[] f = message.split(",");
    try {
      if (f.length > 9 && !f[6].isEmpty() && !f[6].equals("0") && !f[9].isEmpty()) {
        nmeaAltitude = Double.parseDouble(f[9]); nmeaTime = SystemClock.elapsedRealtime();
      }
    } catch (NumberFormatException ignored) { }
  };

  void startLocation() {
    stopLocation();
    if (!has(Manifest.permission.ACCESS_FINE_LOCATION) && !has(Manifest.permission.ACCESS_COARSE_LOCATION)) { status("blocked"); return; }
    boolean any = false;
    for (String p : new String[] {LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) {
      try {
        if (!locations.getAllProviders().contains(p)) continue;
        locations.requestLocationUpdates(p, 1000, 0, this, Looper.getMainLooper());
        listening = true;
        any |= locations.isProviderEnabled(p);
      } catch (SecurityException ignored) { /* only approximate location was allowed */ }
    }
    try { locations.addNmeaListener(nmea, new Handler(Looper.getMainLooper())); } catch (SecurityException ignored) { }
    SensorManager sensors = (SensorManager) getSystemService(SENSOR_SERVICE);
    Sensor rotation = sensors.getDefaultSensor(Sensor.TYPE_ROTATION_VECTOR);
    if (rotation != null) sensors.registerListener(compass, rotation, SensorManager.SENSOR_DELAY_UI);
    status(any ? "searching" : "off");
  }

  void stopLocation() {
    ((SensorManager) getSystemService(SENSOR_SERVICE)).unregisterListener(compass);
    if (listening) { locations.removeUpdates(this); locations.removeNmeaListener(nmea); }
    listening = false; best = null; nmeaTime = -1;
  }

  @Override public void onLocationChanged(Location l) {
    // Prefer the more accurate source, unless it has gone quiet.
    if (best != null && l.getAccuracy() > best.getAccuracy() * 1.5f && !l.getProvider().equals(best.getProvider())
        && l.getElapsedRealtimeNanos() - best.getElapsedRealtimeNanos() < 10_000_000_000L) return;
    best = l;
    double fallback = nmeaTime >= 0 && SystemClock.elapsedRealtime() - nmeaTime < 10000 ? nmeaAltitude : Double.NaN;
    altitudeWork.execute(() -> {
      double sea = fallback;
      if (Build.VERSION.SDK_INT >= 34 && l.hasAltitude()) {
        try {
          if (!l.hasMslAltitude()) {
            if (converter == null) converter = new AltitudeConverter();
            ((AltitudeConverter) converter).addMslAltitudeToLocation(this, l);
          }
          sea = l.getMslAltitudeMeters();
        } catch (Exception ignored) { }
      }
      try {
        JSONObject o = new JSONObject().put("state", "fix").put("lat", l.getLatitude()).put("lon", l.getLongitude()).put("accuracy", l.getAccuracy());
        if (!Double.isNaN(sea)) o.put("altitude", sea);
        send("gps", o);
      } catch (Exception ignored) { }
    });
  }
  @Override public void onProviderEnabled(String p) { if (best == null) status("searching"); }
  @Override public void onProviderDisabled(String p) {
    if (!locations.isProviderEnabled(LocationManager.GPS_PROVIDER) && !locations.isProviderEnabled(LocationManager.NETWORK_PROVIDER)) { best = null; status("off"); }
  }
  @Override public void onStatusChanged(String p, int s, Bundle b) { }

  // ---------- compass ----------
  long headingSent;
  final SensorEventListener compass = new SensorEventListener() {
    @Override public void onAccuracyChanged(Sensor s, int a) { }
    @Override public void onSensorChanged(SensorEvent e) {
      long now = SystemClock.elapsedRealtime();
      if (now - headingSent < 400) return;
      headingSent = now;
      float[] r = new float[9];
      SensorManager.getRotationMatrixFromVector(r, e.values);
      // Direction the phone's back points: east and north parts.
      double east = -r[2], north = -r[5];
      try {
        JSONObject o = new JSONObject().put("state", "heading");
        if (Math.hypot(east, north) > 0.3) { // pointing straight up or down has no direction
          double degrees = Math.toDegrees(Math.atan2(east, north));
          Location l = best;
          if (l != null) degrees += new GeomagneticField((float) l.getLatitude(), (float) l.getLongitude(), 0, System.currentTimeMillis()).getDeclination();
          o.put("degrees", (degrees + 360) % 360);
        }
        send("gps", o);
      } catch (Exception ignored) { }
    }
  };

  // ---------- called by the page ----------
  class Bridge {
    @JavascriptInterface public void startLocation() { runOnUiThread(MainActivity.this::startLocation); }
    @JavascriptInterface public void stopLocation() { runOnUiThread(MainActivity.this::stopLocation); }

    @JavascriptInterface public void address(int id, double lat, double lon) {
      work.execute(() -> {
        JSONObject o = new JSONObject();
        try {
          o.put("id", id);
          List<Address> found = Geocoder.isPresent() ? new Geocoder(MainActivity.this, Locale.ENGLISH).getFromLocation(lat, lon, 1) : null;
          if (found != null && !found.isEmpty()) {
            Address a = found.get(0);
            String town = a.getLocality() != null ? a.getLocality() : a.getSubAdminArea();
            o.put("line", a.getAddressLine(0)).put("town", town).put("region", a.getAdminArea())
                .put("country", a.getCountryName()).put("code", a.getCountryCode());
          }
        } catch (Exception ignored) { }
        send("reply", o);
      });
    }

    @JavascriptInterface public void save(int id, String name, String base64) {
      saveWork.execute(() -> {
        JSONObject o = new JSONObject();
        Uri uri = null;
        try {
          o.put("id", id);
          uri = store(name, Base64.decode(base64, Base64.DEFAULT));
          o.put("uri", uri.toString());
        } catch (Exception e) { android.util.Log.e("GPSCamera", "save", e); }
        send("reply", o);
      });
    }

    @JavascriptInterface public int sensorAngle(boolean front) {
      try {
        android.hardware.camera2.CameraManager m = (android.hardware.camera2.CameraManager) getSystemService(CAMERA_SERVICE);
        int want = front ? android.hardware.camera2.CameraCharacteristics.LENS_FACING_FRONT : android.hardware.camera2.CameraCharacteristics.LENS_FACING_BACK;
        for (String id : m.getCameraIdList()) {
          android.hardware.camera2.CameraCharacteristics c = m.getCameraCharacteristics(id);
          if (Integer.valueOf(want).equals(c.get(android.hardware.camera2.CameraCharacteristics.LENS_FACING)))
            return c.get(android.hardware.camera2.CameraCharacteristics.SENSOR_ORIENTATION);
        }
      } catch (Exception ignored) { }
      return -1;
    }

    @JavascriptInterface public void share(String uri) {
      Uri u = Uri.parse(uri);
      if (!"media".equals(u.getAuthority())) return;
      Intent i = new Intent(Intent.ACTION_SEND).setType("image/jpeg").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
      i.setClipData(ClipData.newRawUri("", u));
      runOnUiThread(() -> startActivity(Intent.createChooser(i, null)));
    }
  }

  Uri store(String name, byte[] jpeg) throws IOException {
    ContentValues v = new ContentValues();
    v.put(MediaStore.Images.Media.DISPLAY_NAME, name);
    v.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
    v.put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis());
    if (Build.VERSION.SDK_INT >= 29) {
      v.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_DCIM + "/GPS Camera");
      v.put(MediaStore.Images.Media.IS_PENDING, 1);
    } else {
      File dir = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DCIM), "GPS Camera");
      dir.mkdirs();
      v.put(MediaStore.Images.Media.DATA, new File(dir, name).getPath());
    }
    ContentResolver r = getContentResolver();
    Uri uri = r.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, v);
    if (uri == null) throw new IOException("no gallery entry");
    try {
      try (OutputStream out = r.openOutputStream(uri)) { out.write(jpeg); }
      if (Build.VERSION.SDK_INT >= 29) {
        ContentValues done = new ContentValues();
        done.put(MediaStore.Images.Media.IS_PENDING, 0);
        r.update(uri, done, null, null);
      }
      return uri;
    } catch (IOException | RuntimeException e) { r.delete(uri, null, null); throw e; }
  }

  @Override public void onBackPressed() {
    web.evaluateJavascript("!!(window.__back&&__back())", handled -> { if (!"true".equals(handled)) finish(); });
  }
  @Override protected void onStop() { super.onStop(); stopLocation(); }
  @Override protected void onDestroy() {
    stopLocation(); work.shutdown(); altitudeWork.shutdown(); saveWork.shutdown();
    WebView w = web; web = null; w.destroy();
    super.onDestroy();
  }
}
