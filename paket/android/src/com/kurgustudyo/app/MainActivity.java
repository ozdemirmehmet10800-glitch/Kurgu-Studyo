package com.kurgustudyo.app;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.view.View;
import android.view.WindowInsets;
import android.widget.FrameLayout;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/* Uygulamanın tamamı paketin içindeki web arayüzüdür; bu sınıf onu bir pencerede açar,
   dosya seçme, kamera izni ve kaydetme işlerini Android'e bağlar. */
public class MainActivity extends Activity {
    /* Android'in paket içi dosyalar için ayırdığı adres; https olduğu için bütün web özellikleri açılır */
    private static final String HOST = "appassets.androidplatform.net";
    private static final int PICK = 1;
    private static final int PERMISSIONS = 2;

    private WebView web;
    private ValueCallback<Uri[]> chooser;
    private PermissionRequest waiting;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        final int bar = Color.rgb(21, 21, 24);
        if (Build.VERSION.SDK_INT < 35) {
            getWindow().setStatusBarColor(bar);
            getWindow().setNavigationBarColor(bar);
        }
        web = new WebView(this);
        web.setBackgroundColor(Color.rgb(11, 11, 13));
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(bar);
        root.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        setContentView(root);
        /* Android 15 ve üstünde uygulama ekranın tamamına çizilir; sistem çubukları, çentik ve klavye payı elle bırakılır */
        if (Build.VERSION.SDK_INT >= 35) {
            root.setOnApplyWindowInsetsListener(new View.OnApplyWindowInsetsListener() {
                @Override
                public WindowInsets onApplyWindowInsets(View view, WindowInsets insets) {
                    Insets pad = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                    view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
                    return WindowInsets.CONSUMED;
                }
            });
        }
        /* Android 13 ve üstünde geri hareketi bu yoldan gelir; eskilerde onBackPressed çalışır */
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, new OnBackInvokedCallback() {
                @Override
                public void onBackInvoked() {
                    goBack();
                }
            });
        }

        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setTextZoom(100);
        web.addJavascriptInterface(new Saver(), "KurguAndroid");
        web.setWebViewClient(new Pages());
        web.setWebChromeClient(new Browser());
        web.loadUrl("https://" + HOST + "/index.html");
    }

    private class Pages extends WebViewClient {
        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri url = request.getUrl();
            if (!HOST.equals(url.getHost())) return null;
            String path = url.getPath();
            if (path == null || path.equals("/")) path = "/index.html";
            try {
                return new WebResourceResponse(typeOf(path), "UTF-8", getAssets().open("www" + path));
            } catch (IOException missing) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found",
                        new HashMap<String, String>(), new ByteArrayInputStream(new byte[0]));
            }
        }

        /* Dış bağlantılar uygulamanın içinde değil, tarayıcıda açılır */
        @Override
        public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            if (HOST.equals(request.getUrl().getHost())) return false;
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, request.getUrl()));
            } catch (Exception ignored) {
                // açabilecek uygulama yok
            }
            return true;
        }
    }

    private static String typeOf(String path) {
        if (path.endsWith(".html")) return "text/html";
        if (path.endsWith(".js")) return "text/javascript";
        if (path.endsWith(".css")) return "text/css";
        if (path.endsWith(".png")) return "image/png";
        if (path.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }

    private class Browser extends WebChromeClient {
        @Override
        public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (chooser != null) chooser.onReceiveValue(null);
            chooser = callback;
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("*/*");
            String[] types = mimeTypes(params.getAcceptTypes());
            if (types.length > 0) intent.putExtra(Intent.EXTRA_MIME_TYPES, types);
            if (params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) {
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            }
            try {
                startActivityForResult(intent, PICK);
            } catch (Exception none) {
                chooser = null;
                return false;
            }
            return true;
        }

        @Override
        public void onPermissionRequest(final PermissionRequest request) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (!HOST.equals(request.getOrigin().getHost())) {
                        request.deny();
                        return;
                    }
                    List<String> needed = new ArrayList<String>();
                    for (String resource : request.getResources()) {
                        String permission = PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) ? Manifest.permission.CAMERA
                                : PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) ? Manifest.permission.RECORD_AUDIO : null;
                        if (permission != null && checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED) {
                            needed.add(permission);
                        }
                    }
                    if (needed.isEmpty()) {
                        request.grant(request.getResources());
                    } else {
                        waiting = request;
                        requestPermissions(needed.toArray(new String[0]), PERMISSIONS);
                    }
                }
            });
        }
    }

    /* Web'in "accept" listesini Android dosya türlerine çevirir */
    private static String[] mimeTypes(String[] accepted) {
        Set<String> types = new LinkedHashSet<String>();
        if (accepted != null) {
            for (String group : accepted) {
                for (String item : group.split(",")) {
                    String value = item.trim().toLowerCase();
                    if (value.contains("/")) {
                        types.add(value);
                    } else if (value.equals(".srt") || value.equals(".vtt")) {
                        types.add("text/*");
                        types.add("application/x-subrip");
                        types.add("application/octet-stream");
                    }
                }
            }
        }
        return types.toArray(new String[0]);
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        if (code != PICK || chooser == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            ClipData many = data.getClipData();
            if (many != null) {
                files = new Uri[many.getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = many.getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] { data.getData() };
            }
        }
        chooser.onReceiveValue(files);
        chooser = null;
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] results) {
        if (code != PERMISSIONS || waiting == null) return;
        boolean all = results.length > 0;
        for (int r : results) all &= r == PackageManager.PERMISSION_GRANTED;
        if (all) waiting.grant(waiting.getResources());
        else waiting.deny();
        waiting = null;
    }

    /* Geri tuşu önce açık pencereyi, sayfayı veya seçimi kapatır */
    @Override
    public void onBackPressed() {
        goBack();
    }

    private void goBack() {
        web.evaluateJavascript("!!(window.KurguBack && window.KurguBack())", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) moveTaskToBack(true);
            }
        });
    }

    @Override
    protected void onStop() {
        super.onStop();
        web.evaluateJavascript("window.App && App.player && App.player.pause()", null);
    }

    /* Dışa aktarılan dosyaları parça parça alıp galeriye veya İndirilenler'e yazar */
    private class Saver {
        private final Map<Integer, Uri> targets = new HashMap<Integer, Uri>();
        private final Map<Integer, OutputStream> streams = new HashMap<Integer, OutputStream>();
        private final Map<Integer, String> folders = new HashMap<Integer, String>();
        private int next = 1;

        @JavascriptInterface
        public synchronized int begin(String name, String type) {
            try {
                Uri collection;
                String directory;
                if (type.startsWith("video/")) {
                    collection = MediaStore.Video.Media.EXTERNAL_CONTENT_URI;
                    directory = Environment.DIRECTORY_MOVIES;
                } else if (type.startsWith("audio/")) {
                    collection = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
                    directory = Environment.DIRECTORY_MUSIC;
                } else if (type.startsWith("image/")) {
                    collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                    directory = Environment.DIRECTORY_PICTURES;
                } else {
                    collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    directory = Environment.DIRECTORY_DOWNLOADS;
                }
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, type);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, directory + "/Kurgu Studyo");
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri target = getContentResolver().insert(collection, values);
                if (target == null) return 0;
                int id = next++;
                targets.put(id, target);
                folders.put(id, directory + "/Kurgu Studyo");
                streams.put(id, getContentResolver().openOutputStream(target));
                return id;
            } catch (Exception failed) {
                return 0;
            }
        }

        @JavascriptInterface
        public synchronized boolean write(int id, String base64) {
            try {
                streams.get(id).write(Base64.decode(base64, Base64.DEFAULT));
                return true;
            } catch (Exception failed) {
                return false;
            }
        }

        /* Başarılıysa klasör adını, değilse boş metin döndürür */
        @JavascriptInterface
        public synchronized String finish(int id, boolean keep) {
            Uri target = targets.remove(id);
            OutputStream stream = streams.remove(id);
            String folder = folders.remove(id);
            if (target == null) return "";
            try {
                if (stream != null) stream.close();
                if (!keep) {
                    getContentResolver().delete(target, null, null);
                    return "";
                }
                ContentValues done = new ContentValues();
                done.put(MediaStore.MediaColumns.IS_PENDING, 0);
                getContentResolver().update(target, done, null, null);
                return folder;
            } catch (Exception failed) {
                getContentResolver().delete(target, null, null);
                return "";
            }
        }
    }
}
