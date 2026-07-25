use tauri::{WebviewWindow, WindowEvent};

const MAIN_CORNER_RADIUS: f64 = 19.0;
const REMINDER_CORNER_RADIUS: f64 = 26.0;

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum WindowFrameKind {
    Main,
    Reminder,
}

impl WindowFrameKind {
    fn from_label(label: &str) -> Option<Self> {
        match label {
            "main" => Some(Self::Main),
            "reminder" => Some(Self::Reminder),
            _ => None,
        }
    }
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
struct FrameProfile {
    corner_radius_px: i32,
    custom_region: bool,
    square: bool,
}

pub fn configure(window: &WebviewWindow, kind: WindowFrameKind) {
    apply_material(window);
    refresh(window, kind);
}

pub fn handle_window_event(window: &WebviewWindow, event: &WindowEvent) {
    if !matches!(
        event,
        WindowEvent::Resized(_) | WindowEvent::ScaleFactorChanged { .. }
    ) {
        return;
    }
    if let Some(kind) = WindowFrameKind::from_label(window.label()) {
        refresh(window, kind);
    }
}

fn refresh(window: &WebviewWindow, kind: WindowFrameKind) {
    let maximized = kind == WindowFrameKind::Main && window.is_maximized().unwrap_or(false);
    let scale_factor = window.scale_factor().unwrap_or(1.0);
    let profile = frame_profile(kind, maximized, scale_factor);
    apply_native_frame(window, profile);
}

fn frame_profile(kind: WindowFrameKind, maximized: bool, scale_factor: f64) -> FrameProfile {
    if maximized {
        return FrameProfile {
            corner_radius_px: 0,
            custom_region: false,
            square: true,
        };
    }

    let logical_radius = match kind {
        WindowFrameKind::Main => MAIN_CORNER_RADIUS,
        WindowFrameKind::Reminder => REMINDER_CORNER_RADIUS,
    };
    FrameProfile {
        corner_radius_px: (logical_radius * scale_factor.max(0.1)).round() as i32,
        // Prefer compositor-owned rounding on supported Windows versions. A
        // forced SetWindowRgn on a transparent WebView can expose black corner
        // pixels; the radius remains available as the Windows 10 fallback.
        custom_region: false,
        square: false,
    }
}

#[cfg(windows)]
fn apply_material(window: &WebviewWindow) {
    if window_vibrancy::apply_mica(window, None).is_err() {
        let _ = window_vibrancy::apply_acrylic(window, Some((235, 241, 248, 215)));
    }
}

#[cfg(not(windows))]
fn apply_material(_window: &WebviewWindow) {}

#[cfg(windows)]
fn apply_native_frame(window: &WebviewWindow, profile: FrameProfile) {
    use std::ptr::null_mut;
    use windows_sys::Win32::{
        Foundation::HWND,
        Graphics::{
            Dwm::{
                DwmSetWindowAttribute, DWMWA_BORDER_COLOR, DWMWA_COLOR_NONE,
                DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_DONOTROUND, DWMWCP_ROUND,
            },
            Gdi::{CreateRoundRectRgn, DeleteObject, SetWindowRgn},
        },
    };

    let Ok(handle) = window.hwnd() else {
        log::warn!(
            "failed to obtain native handle for window {}",
            window.label()
        );
        return;
    };
    let hwnd = handle.0 as HWND;

    let border_color = DWMWA_COLOR_NONE;
    let corner_preference = if profile.square || profile.custom_region {
        DWMWCP_DONOTROUND
    } else {
        DWMWCP_ROUND
    };
    unsafe {
        let _ = DwmSetWindowAttribute(
            hwnd,
            DWMWA_BORDER_COLOR as u32,
            (&border_color as *const u32).cast(),
            std::mem::size_of_val(&border_color) as u32,
        );
    }
    let dwm_corner_result = unsafe {
        DwmSetWindowAttribute(
            hwnd,
            DWMWA_WINDOW_CORNER_PREFERENCE as u32,
            (&corner_preference as *const i32).cast(),
            std::mem::size_of_val(&corner_preference) as u32,
        )
    };

    if profile.square {
        unsafe {
            SetWindowRgn(hwnd, null_mut(), 1);
        }
        return;
    }

    if !profile.custom_region && dwm_corner_result >= 0 {
        unsafe {
            SetWindowRgn(hwnd, null_mut(), 1);
        }
        return;
    }

    let Ok(size) = window.inner_size() else {
        log::warn!("failed to read native size for window {}", window.label());
        return;
    };
    let diameter = profile.corner_radius_px.saturating_mul(2).max(2);
    let region = unsafe {
        CreateRoundRectRgn(
            0,
            0,
            size.width.saturating_add(1) as i32,
            size.height.saturating_add(1) as i32,
            diameter,
            diameter,
        )
    };
    if region.is_null() {
        log::warn!(
            "failed to create rounded region for window {}",
            window.label()
        );
        return;
    }
    if unsafe { SetWindowRgn(hwnd, region, 1) } == 0 {
        unsafe {
            DeleteObject(region);
        }
        log::warn!(
            "failed to apply rounded region for window {}",
            window.label()
        );
    }
}

#[cfg(not(windows))]
fn apply_native_frame(_window: &WebviewWindow, _profile: FrameProfile) {}

#[cfg(test)]
mod tests {
    use super::{frame_profile, WindowFrameKind};

    /// 验证主窗口 19px 逻辑圆角会按当前 DPI 缩放，并优先交给 DWM 绘制。
    #[test]
    fn main_window_uses_dwm_rounding_at_normal_size() {
        let profile = frame_profile(WindowFrameKind::Main, false, 1.5);
        assert_eq!(profile.corner_radius_px, 29);
        assert!(!profile.custom_region);
        assert!(!profile.square);
    }

    #[test]
    fn maximized_main_window_is_square() {
        let profile = frame_profile(WindowFrameKind::Main, true, 2.0);
        assert_eq!(profile.corner_radius_px, 0);
        assert!(!profile.custom_region);
        assert!(profile.square);
    }

    #[test]
    fn reminder_window_prefers_dwm_rounding_with_dpi_aware_fallback() {
        let profile = frame_profile(WindowFrameKind::Reminder, false, 1.25);
        assert_eq!(profile.corner_radius_px, 33);
        assert!(!profile.custom_region);
        assert!(!profile.square);
    }
}
