package in.srikalaimagal.typingthalaiva;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import android.content.res.Configuration;
import android.view.InputDevice;
import org.junit.Test;

public class MainActivityKeyboardBridgeTest {

    @Test
    public void quoteJsString_handlesPlainAndNullNames() {
        assertEquals("\"Dell KB216 Wired USB Keyboard\"", MainActivity.quoteJsString("Dell KB216 Wired USB Keyboard"));
        assertEquals("\"\"", MainActivity.quoteJsString(null));
        assertEquals("\"\"", MainActivity.quoteJsString(""));
    }

    @Test
    public void quoteJsString_escapesQuotesBackslashesAndControls() {
        String raw = "O'Brien \"Pro\"\\KB\n\r\t\b\f\u0000\u001f\u2028\u2029</script>";
        String quoted = MainActivity.quoteJsString(raw);
        assertEquals(
            "\"O'Brien \\\"Pro\\\"\\\\KB\\n\\r\\t\\b\\f\\u0000\\u001f\\u2028\\u2029\\u003c/script\\u003e\"",
            quoted
        );
        assertFalse(quoted.contains("\n"));
        assertFalse(quoted.contains("\r"));
        assertFalse(quoted.contains("\u2028"));
        assertFalse(quoted.contains("\u2029"));
        assertFalse(quoted.contains("<"));
        assertFalse(quoted.contains(">"));
    }

    @Test
    public void normalizeKeyboardName_fallsBackOnNullOrBlank() {
        assertEquals("Standard Physical Keyboard", MainActivity.normalizeKeyboardName(null));
        assertEquals("Standard Physical Keyboard", MainActivity.normalizeKeyboardName(""));
        assertEquals("Standard Physical Keyboard", MainActivity.normalizeKeyboardName("   \t  "));
        assertEquals("TVS Gold USB", MainActivity.normalizeKeyboardName("  TVS Gold USB  "));
    }

    @Test
    public void buildKeyboardStatusJs_usesQuotedNameInBothCallbacks() {
        String js = MainActivity.buildKeyboardStatusJs(true, "Bob's \"BT\"\\KB\n1");
        String expectedQuoted = "\"Bob's \\\"BT\\\"\\\\KB\\n1\"";
        assertTrue(js.contains("window.onOTGKeyboardStateChanged(true, " + expectedQuoted + ")"));
        assertTrue(js.contains("new CustomEvent('otg-keyboard-status', { detail: { connected: true, deviceName: " + expectedQuoted + " } })"));

        String disconnectedJs = MainActivity.buildKeyboardStatusJs(false, null);
        assertTrue(disconnectedJs.contains("window.onOTGKeyboardStateChanged(false, \"Standard Physical Keyboard\")"));
    }

    @Test
    public void isPhysicalAlphabeticKeyboard_filtersVirtualAndNonAlphabeticDevices() {
        int keyboardSource = InputDevice.SOURCE_KEYBOARD;
        int combinedSource = InputDevice.SOURCE_KEYBOARD | InputDevice.SOURCE_DPAD;

        assertTrue(MainActivity.isPhysicalAlphabeticKeyboard(false, keyboardSource, InputDevice.KEYBOARD_TYPE_ALPHABETIC));
        assertTrue(MainActivity.isPhysicalAlphabeticKeyboard(false, combinedSource, InputDevice.KEYBOARD_TYPE_ALPHABETIC));

        // Virtual / software keyboard must be rejected
        assertFalse(MainActivity.isPhysicalAlphabeticKeyboard(true, keyboardSource, InputDevice.KEYBOARD_TYPE_ALPHABETIC));
        // Non-alphabetic keypad (volume/power/dpad) must be rejected
        assertFalse(MainActivity.isPhysicalAlphabeticKeyboard(false, keyboardSource, InputDevice.KEYBOARD_TYPE_NON_ALPHABETIC));
        assertFalse(MainActivity.isPhysicalAlphabeticKeyboard(false, keyboardSource, InputDevice.KEYBOARD_TYPE_NONE));
        // Non-keyboard source must be rejected
        assertFalse(MainActivity.isPhysicalAlphabeticKeyboard(false, InputDevice.SOURCE_TOUCHSCREEN, InputDevice.KEYBOARD_TYPE_ALPHABETIC));
    }

    @Test
    public void isHardwareQwertyConfig_acceptsOnlyQwerty() {
        assertTrue(MainActivity.isHardwareQwertyConfig(Configuration.KEYBOARD_QWERTY));
        assertFalse(MainActivity.isHardwareQwertyConfig(Configuration.KEYBOARD_NOKEYS));
        assertFalse(MainActivity.isHardwareQwertyConfig(Configuration.KEYBOARD_12KEY));
        assertFalse(MainActivity.isHardwareQwertyConfig(Configuration.KEYBOARD_UNDEFINED));
    }
}
