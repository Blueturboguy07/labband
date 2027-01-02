package com.publikhq.soundtest;

import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.graphics.Bitmap;
import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(StudioPlugin.class);
        registerPlugin(PublikPlugin.class);
        registerPlugin(CameraPlugin.class);
        registerPlugin(UpdatePlugin.class);
        registerPlugin(MidiPlugin.class);
        // The page shows "From Screenshots" only when this plugin is there.
        if (ShotReader.INSTANCE.isHere(this)) registerPlugin(ShotsPlugin.class);
        // Android makes this activity again for another text size, and when the person comes back after it closed LabBand in the background.
        // It gives the first intent each time, but the files of another app in it came in already.
        if (savedInstanceState != null) setIntent(new Intent(Intent.ACTION_MAIN));
        // A tablet may open LabBand on its side. The manifest holds a phone upright until the page says more (StudioPlugin.turn).
        if (getResources().getConfiguration().smallestScreenWidthDp >= 600) setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // From version 150 on, the WebView vibrates at every hold, also on a place that does nothing. Only a hold in a text field keeps this vibration.
        // The holds of the app itself do not use it: they vibrate through StudioPlugin.haptic.
        WebView web = getBridge().getWebView();
        web.setOnLongClickListener(view -> {
            web.setHapticFeedbackEnabled(web.getHitTestResult().getType() == WebView.HitTestResult.EDIT_TEXT_TYPE);
            return false;
        });
        // Android puts a gray play sign on a video until its first picture is ready. Video Mix shows its own dark page there.
        web.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public Bitmap getDefaultVideoPoster() {
                return Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888);
            }
        });
        // The page closes its own panels and screens first. On the first screen the app goes to the back.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                getBridge().getWebView().evaluateJavascript("!!(window.studioBack && window.studioBack())", done -> {
                    if (!"true".equals(done)) moveTaskToBack(true);
                });
            }
        });
    }
}
