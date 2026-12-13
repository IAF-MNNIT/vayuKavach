import React, { forwardRef, useCallback, useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, ScrollView, StatusBar, TextInput, View } from 'react-native';

// Scroll container for every screen with text fields. It keeps the field being typed in, and the
// button under it, visible above the on-screen keyboard.
//
// The app draws edge-to-edge (Expo SDK 54), so on Android the window no longer shrinks when the keyboard
// opens (adjustResize has no effect), and KeyboardAvoidingView measures itself against its parent rather
// than the screen, so it gets the overlap wrong under a header. This container measures where it sits on
// the screen and adds bottom padding equal to the part the keyboard covers. The ScrollView then ends at
// the top of the keyboard, so everything stays reachable by scrolling. The focused field is then scrolled
// into view with `room` to spare below it for the next field or the button.
// `footer` is a bar fixed under the scroll area (e.g. a Submit button); it stays above the keyboard too.
const SHOW = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow';
const HIDE = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide';
// On Android, measureInWindow counts from just below the status bar, but the keyboard's screenY counts
// from the top of the screen (measured on the emulator: a view at the top of the screen reports y = -24).
const TOP = Platform.OS === 'android' ? (StatusBar.currentHeight || 0) : 0;

export const KeyboardScroll = forwardRef(function KeyboardScroll({ children, footer, room = 112, style, onScroll, onLayout, ...rest }, ref) {
  const box = useRef(null);
  const sv = useRef(null);
  const offset = useRef(0);   // current scroll position
  const viewH = useRef(0);    // visible height of the scroll area
  const kbTop = useRef(null); // top edge of the keyboard on screen while it is open
  const [pad, setPad] = useState(0);
  const setSv = useCallback(node => {
    sv.current = node;
    if (typeof ref === 'function') ref(node); else if (ref) ref.current = node;
  }, [ref]);

  // bottom padding = the part of this container that the keyboard covers
  const fit = useCallback(() => {
    if (kbTop.current == null || !box.current) { setPad(0); return; }
    box.current.measureInWindow((x, y, w, h) => {
      if (kbTop.current == null || !h) return;
      const p = Math.max(0, Math.round(y + h + TOP - kbTop.current));
      setPad(old => (Math.abs(old - p) > 1 ? p : old));
    });
  }, []);

  // scroll so that the focused field sits above the keyboard, with `room` left below it
  const reveal = useCallback(() => {
    const input = TextInput.State.currentlyFocusedInput ? TextInput.State.currentlyFocusedInput() : null;
    const scroll = sv.current;
    const inner = scroll && scroll.getInnerViewRef ? scroll.getInnerViewRef() : null;
    if (kbTop.current == null || !input || !inner || typeof input.measureLayout !== 'function') return;
    input.measureLayout(inner, (x, y, w, h) => {
      const view = viewH.current; const cur = offset.current;
      if (!view || !sv.current) return;
      let to = cur;
      if (y + h + room > cur + view) to = y + h + room - view; // show what follows the field
      if (y - 12 < to) to = Math.max(0, y - 12);              // but never hide the field itself
      if (Math.abs(to - cur) > 2) sv.current.scrollTo({ y: to, animated: true });
    }, () => {}); // the focused field is not in this scroll area: nothing to do
  }, [room]);

  useEffect(() => {
    const shown = Keyboard.addListener(SHOW, e => { kbTop.current = e && e.endCoordinates ? e.endCoordinates.screenY : null; fit(); });
    const hidden = Keyboard.addListener(HIDE, () => { kbTop.current = null; setPad(0); });
    // the screen opened while the keyboard was already up
    if (Keyboard.isVisible && Keyboard.isVisible()) { const m = Keyboard.metrics(); if (m) { kbTop.current = m.screenY; fit(); } }
    return () => { shown.remove(); hidden.remove(); };
  }, [fit]);

  return (
    // focus events bubble up from any TextInput inside, so this one handler covers every field
    <View ref={box} collapsable={false} style={[{ flex: 1 }, style]} onLayout={fit} onFocus={() => setTimeout(reveal, 0)}>
      <ScrollView ref={setSv} style={{ flex: 1 }} keyboardShouldPersistTaps="handled" scrollEventThrottle={16} {...rest}
        onScroll={e => { offset.current = e.nativeEvent.contentOffset.y; if (onScroll) onScroll(e); }}
        onLayout={e => {
          const h = e.nativeEvent.layout.height; const changed = Math.abs(h - viewH.current) > 1;
          viewH.current = h;
          if (changed) reveal(); // the keyboard opened or closed and the scroll area changed size
          if (onLayout) onLayout(e);
        }}>
        {children}
      </ScrollView>
      {footer || null}
      {pad > 0 ? <View style={{ height: pad }} /> : null}
    </View>
  );
});
