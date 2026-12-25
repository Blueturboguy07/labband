package com.publikhq.soundtest;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(StudioPlugin.class);
        registerPlugin(PublikPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // An old WebView does not draw behind the clock and the navigation bar. That part is black like the studio.
        getWindow().getDecorView().setBackgroundColor(0xFF010101);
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
