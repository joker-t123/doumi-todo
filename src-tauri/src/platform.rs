use crate::{error::AppResult, models::AppSettings};

#[cfg(windows)]
use std::sync::{Arc, OnceLock};

#[cfg(windows)]
use tokio::sync::Notify;

#[cfg(windows)]
static SYSTEM_WAKE: OnceLock<Arc<Notify>> = OnceLock::new();

#[cfg(windows)]
pub fn play_notification_sound() {
    use windows_sys::Win32::{
        System::Diagnostics::Debug::MessageBeep, UI::WindowsAndMessaging::MB_ICONASTERISK,
    };

    // MessageBeep uses the user's configured Windows sound scheme and keeps no audio engine alive.
    unsafe {
        MessageBeep(MB_ICONASTERISK);
    }
}

#[cfg(not(windows))]
pub fn play_notification_sound() {}

#[cfg(windows)]
pub fn start_system_event_listener(wake: Arc<Notify>) {
    if SYSTEM_WAKE.set(wake).is_err() {
        return;
    }
    let result = std::thread::Builder::new()
        .name("doumi-system-events".into())
        .spawn(run_system_event_loop);
    if let Err(error) = result {
        log::error!("failed to start Windows system event listener: {error}");
    }
}

#[cfg(not(windows))]
pub fn start_system_event_listener(_wake: std::sync::Arc<tokio::sync::Notify>) {}

#[cfg(windows)]
fn run_system_event_loop() {
    use std::ptr::{null, null_mut};
    use windows_sys::Win32::{
        System::{
            LibraryLoader::GetModuleHandleW,
            RemoteDesktop::{WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION},
        },
        UI::WindowsAndMessaging::{
            CreateWindowExW, DispatchMessageW, GetMessageW, RegisterClassW, TranslateMessage,
            CS_HREDRAW, CS_VREDRAW, MSG, WNDCLASSW,
        },
    };

    let class_name: Vec<u16> = "DoumiSystemEventWindow\0".encode_utf16().collect();
    unsafe {
        let instance = GetModuleHandleW(null());
        let window_class = WNDCLASSW {
            style: CS_HREDRAW | CS_VREDRAW,
            lpfnWndProc: Some(system_event_window_proc),
            hInstance: instance,
            lpszClassName: class_name.as_ptr(),
            ..std::mem::zeroed()
        };
        if RegisterClassW(&window_class) == 0 {
            log::error!("failed to register Windows system event class");
            return;
        }
        let window = CreateWindowExW(
            0,
            class_name.as_ptr(),
            class_name.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            null_mut(),
            null_mut(),
            instance,
            null(),
        );
        if window.is_null() {
            log::error!("failed to create Windows system event window");
            return;
        }
        if WTSRegisterSessionNotification(window, NOTIFY_FOR_THIS_SESSION) == 0 {
            log::warn!("failed to register Windows session notifications");
        }
        let mut message: MSG = std::mem::zeroed();
        while GetMessageW(&mut message, null_mut(), 0, 0) > 0 {
            TranslateMessage(&message);
            DispatchMessageW(&message);
        }
    }
}

#[cfg(windows)]
unsafe extern "system" fn system_event_window_proc(
    window: windows_sys::Win32::Foundation::HWND,
    message: u32,
    wparam: windows_sys::Win32::Foundation::WPARAM,
    lparam: windows_sys::Win32::Foundation::LPARAM,
) -> windows_sys::Win32::Foundation::LRESULT {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        DefWindowProcW, PBT_APMRESUMEAUTOMATIC, PBT_APMRESUMESUSPEND, WM_POWERBROADCAST,
        WM_TIMECHANGE, WM_WTSSESSION_CHANGE, WTS_SESSION_UNLOCK,
    };

    let should_wake = message == WM_TIMECHANGE
        || (message == WM_POWERBROADCAST
            && matches!(wparam as u32, PBT_APMRESUMEAUTOMATIC | PBT_APMRESUMESUSPEND))
        || (message == WM_WTSSESSION_CHANGE && wparam as u32 == WTS_SESSION_UNLOCK);
    if should_wake {
        if let Some(wake) = SYSTEM_WAKE.get() {
            wake.notify_one();
        }
    }
    DefWindowProcW(window, message, wparam, lparam)
}

#[cfg(windows)]
pub fn sync_autostart(settings: &AppSettings) -> AppResult<()> {
    use winreg::{enums::HKEY_CURRENT_USER, RegKey};

    let executable = std::env::current_exe().map_err(|error| error.to_string())?;
    let command = format!("\"{}\" --background", executable.display());
    let current_user = RegKey::predef(HKEY_CURRENT_USER);
    let (run_key, _) = current_user
        .create_subkey("Software\\Microsoft\\Windows\\CurrentVersion\\Run")
        .map_err(|error| error.to_string())?;
    if settings.autostart_enabled {
        run_key
            .set_value("DoumiTodo", &command)
            .map_err(|error| error.to_string())?;
    }
    remove_autostart_entry(&run_key, "ChengriTodo")?;
    if !settings.autostart_enabled {
        remove_autostart_entry(&run_key, "DoumiTodo")?;
    }
    Ok(())
}

#[cfg(windows)]
fn remove_autostart_entry(run_key: &winreg::RegKey, name: &str) -> AppResult<()> {
    match run_key.delete_value(name) {
        Ok(()) => Ok(()),
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(()),
        Err(error) => Err(error.to_string()),
    }
}

#[cfg(not(windows))]
pub fn sync_autostart(_settings: &AppSettings) -> AppResult<()> {
    Ok(())
}
