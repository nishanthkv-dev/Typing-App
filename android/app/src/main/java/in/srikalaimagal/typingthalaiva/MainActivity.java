package in.srikalaimagal.typingthalaiva;

import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Color;
import android.hardware.input.InputManager;
import android.os.Bundle;
import android.view.InputDevice;
import android.view.View;
import android.view.WindowManager;
import android.view.inputmethod.InputMethodManager;
import android.webkit.JavascriptInterface;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity implements InputManager.InputDeviceListener {

    private InputManager inputManager;

    public class NativeKeyboardBridge {
        @JavascriptInterface
        public boolean isPhysicalKeyboardConnected() {
            return MainActivity.this.checkPhysicalKeyboardConnected();
        }

        @JavascriptInterface
        public String getConnectedKeyboardName() {
            return MainActivity.this.getPhysicalKeyboardName();
        }

        @JavascriptInterface
        public void hideVirtualKeyboard() {
            MainActivity.this.hideVirtualKeyboard();
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WindowInsetsControllerCompat insetsController = WindowCompat.getInsetsController(getWindow(), getWindow().getDecorView());
        if (insetsController != null) {
            insetsController.setAppearanceLightStatusBars(true);
            insetsController.setAppearanceLightNavigationBars(true);
        }

        // Android 15/16 (targetSdk 36) enforces edge-to-edge layout where WebView resolves
        // env(safe-area-inset-*) to 0px; pad root content view for unconsumed system/IME/cutout insets.
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(Color.parseColor("#F8FAFC"));
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, windowInsets) -> {
                Insets sysBars = windowInsets.getInsets(
                    WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
                );
                Insets imeInsets = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
                int bottom = Math.max(sysBars.bottom, imeInsets.bottom);
                v.setPadding(sysBars.left, sysBars.top, sysBars.right, bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }

        inputManager = (InputManager) getSystemService(Context.INPUT_SERVICE);
        if (inputManager != null) {
            inputManager.registerInputDeviceListener(this, null);
        }

        if (bridge != null && bridge.getWebView() != null) {
            bridge.getWebView().addJavascriptInterface(new NativeKeyboardBridge(), "AndroidKeyboardBridge");
        }

        applyKeyboardMode();
    }

    @Override
    public void onResume() {
        super.onResume();
        applyKeyboardMode();
        notifyWebOfKeyboardStatus();
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        if (inputManager != null) {
            inputManager.unregisterInputDeviceListener(this);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        applyKeyboardMode();
        notifyWebOfKeyboardStatus();
    }

    // InputDeviceListener callbacks
    @Override
    public void onInputDeviceAdded(int deviceId) {
        applyKeyboardMode();
        notifyWebOfKeyboardStatus();
    }

    @Override
    public void onInputDeviceRemoved(int deviceId) {
        applyKeyboardMode();
        notifyWebOfKeyboardStatus();
    }

    @Override
    public void onInputDeviceChanged(int deviceId) {
        applyKeyboardMode();
        notifyWebOfKeyboardStatus();
    }

    static boolean isPhysicalAlphabeticKeyboard(boolean isVirtual, int sources, int keyboardType) {
        return !isVirtual
            && (sources & InputDevice.SOURCE_KEYBOARD) == InputDevice.SOURCE_KEYBOARD
            && keyboardType == InputDevice.KEYBOARD_TYPE_ALPHABETIC;
    }

    static boolean isHardwareQwertyConfig(int keyboardConfig) {
        return keyboardConfig == Configuration.KEYBOARD_QWERTY;
    }

    static String normalizeKeyboardName(String rawName) {
        if (rawName == null) {
            return "Standard Physical Keyboard";
        }
        String trimmed = rawName.trim();
        return trimmed.isEmpty() ? "Standard Physical Keyboard" : trimmed;
    }

    static String quoteJsString(String value) {
        String safe = value == null ? "" : value;
        StringBuilder sb = new StringBuilder(safe.length() + 2);
        sb.append('"');
        for (int i = 0; i < safe.length(); i++) {
            char c = safe.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\b': sb.append("\\b"); break;
                case '\f': sb.append("\\f"); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                case '\u2028': sb.append("\\u2028"); break;
                case '\u2029': sb.append("\\u2029"); break;
                case '<': sb.append("\\u003c"); break;
                case '>': sb.append("\\u003e"); break;
                default:
                    if (c < 0x20) {
                        sb.append(String.format(java.util.Locale.ROOT, "\\u%04x", (int) c));
                    } else {
                        sb.append(c);
                    }
                    break;
            }
        }
        sb.append('"');
        return sb.toString();
    }

    static String buildKeyboardStatusJs(boolean connected, String deviceName) {
        String quotedName = quoteJsString(normalizeKeyboardName(deviceName));
        return "if(window.onOTGKeyboardStateChanged){ window.onOTGKeyboardStateChanged(" + connected + ", " + quotedName + "); }"
            + "window.dispatchEvent(new CustomEvent('otg-keyboard-status', { detail: { connected: " + connected + ", deviceName: " + quotedName + " } }));";
    }

    public boolean checkPhysicalKeyboardConnected() {
        if (inputManager != null) {
            int[] deviceIds = inputManager.getInputDeviceIds();
            for (int id : deviceIds) {
                InputDevice device = inputManager.getInputDevice(id);
                if (device != null && isPhysicalAlphabeticKeyboard(device.isVirtual(), device.getSources(), device.getKeyboardType())) {
                    return true;
                }
            }
        }
        Configuration config = getResources().getConfiguration();
        return isHardwareQwertyConfig(config.keyboard);
    }

    public String getPhysicalKeyboardName() {
        if (inputManager != null) {
            int[] deviceIds = inputManager.getInputDeviceIds();
            for (int id : deviceIds) {
                InputDevice device = inputManager.getInputDevice(id);
                if (device != null && isPhysicalAlphabeticKeyboard(device.isVirtual(), device.getSources(), device.getKeyboardType())) {
                    return normalizeKeyboardName(device.getName());
                }
            }
        }
        return "Standard Physical Keyboard";
    }

    public void hideVirtualKeyboard() {
        runOnUiThread(() -> {
            InputMethodManager imm = (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
            if (imm != null && getCurrentFocus() != null) {
                imm.hideSoftInputFromWindow(getCurrentFocus().getWindowToken(), 0);
            }
        });
    }

    private void applyKeyboardMode() {
        runOnUiThread(() -> {
            boolean isPhysical = checkPhysicalKeyboardConnected();
            if (isPhysical) {
                getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_HIDDEN);
                hideVirtualKeyboard();
            } else {
                getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
            }
        });
    }

    private void notifyWebOfKeyboardStatus() {
        if (bridge == null || bridge.getWebView() == null) return;
        final boolean connected = checkPhysicalKeyboardConnected();
        final String js = buildKeyboardStatusJs(connected, getPhysicalKeyboardName());

        bridge.getWebView().post(() -> bridge.getWebView().evaluateJavascript(js, null));
    }
}
