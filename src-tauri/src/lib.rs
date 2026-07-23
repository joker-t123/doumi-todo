mod commands;
mod db;
mod error;
mod models;
mod platform;
mod scheduler;
mod window_frame;

use std::sync::atomic::Ordering;

use tauri::{
    image::Image,
    menu::{Menu, MenuItem},
    tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent},
    Emitter, Manager, RunEvent, WindowEvent,
};

use scheduler::AppState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default()
        .plugin(tauri_plugin_notification::init())
        .plugin(tauri_plugin_single_instance::init(|app, _, _| {
            commands::show_main(app);
        }))
        .invoke_handler(tauri::generate_handler![
            commands::list_items,
            commands::list_items_page,
            commands::get_sidebar_stats,
            commands::save_item,
            commands::delete_item,
            commands::set_item_status,
            commands::list_routine_templates,
            commands::save_routine_template,
            commands::delete_routine_template,
            commands::start_routine,
            commands::list_routine_cycles,
            commands::list_activities,
            commands::get_settings,
            commands::save_settings,
            commands::get_current_reminder,
            commands::respond_reminder,
            commands::window_control,
        ])
        .setup(|app| {
            let data_directory = std::env::var_os("DOUMI_DATA_DIR")
                .map(std::path::PathBuf::from)
                .unwrap_or(app.path().app_local_data_dir()?);
            std::fs::create_dir_all(&data_directory)?;
            let database = db::Database::open(&data_directory.join("chengri.sqlite3"))
                .map_err(std::io::Error::other)?;
            let state = AppState::new(database);
            platform::start_system_event_listener(state.wake.clone());
            if !cfg!(debug_assertions) {
                let settings = state.db.get_settings().map_err(std::io::Error::other)?;
                platform::sync_autostart(&settings).map_err(std::io::Error::other)?;
            }
            app.manage(state);

            if !std::env::args().any(|argument| argument == "--background") {
                commands::show_main(app.handle());
            }
            setup_tray(app.handle())?;
            scheduler::start(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            if let Some(webview_window) = window.app_handle().get_webview_window(window.label()) {
                window_frame::handle_window_event(&webview_window, event);
            }
            if let WindowEvent::CloseRequested { api, .. } = event {
                if window.label() == "reminder" {
                    api.prevent_close();
                    let _ = window.hide();
                }
            }
        });

    let app = match builder.build(tauri::generate_context!()) {
        Ok(app) => app,
        Err(error) => {
            eprintln!("failed to build Doumi: {error}");
            return;
        }
    };
    app.run(|handle, event| match event {
        RunEvent::Resumed => {
            handle.state::<AppState>().wake_scheduler();
        }
        RunEvent::ExitRequested { api, .. }
            if !handle.state::<AppState>().quitting.load(Ordering::SeqCst) =>
        {
            api.prevent_exit();
        }
        _ => {}
    });
}

fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开豆米", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "暂停 / 恢复提醒", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出豆米", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &pause, &quit])?;
    TrayIconBuilder::new()
        .icon(tray_image())
        .tooltip("豆米 · 把今天过清楚")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(|app, event| match event.id.as_ref() {
            "open" => commands::show_main(app),
            "pause" => {
                let state = app.state::<AppState>();
                if let Ok(mut settings) = state.db.get_settings() {
                    settings.reminders_paused = !settings.reminders_paused;
                    if state.db.save_settings(&settings).is_ok() {
                        state.wake_scheduler();
                        let _ = app.emit("settings:changed", settings);
                    }
                }
            }
            "quit" => {
                app.state::<AppState>()
                    .quitting
                    .store(true, Ordering::SeqCst);
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                commands::show_main(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

fn tray_image() -> Image<'static> {
    let size = 32u32;
    let mut pixels = vec![0u8; (size * size * 4) as usize];
    for y in 0..size {
        for x in 0..size {
            let index = ((y * size + x) * 4) as usize;
            let dx = (x as f32 - 15.5).abs();
            let dy = (y as f32 - 15.5).abs();
            let inside = dx <= 13.5
                && dy <= 13.5
                && !(dx > 10.5 && dy > 10.5 && (dx - 10.5).powi(2) + (dy - 10.5).powi(2) > 9.0);
            if inside {
                pixels[index] = (74 + y * 2) as u8;
                pixels[index + 1] = (126 + x * 2).min(220) as u8;
                pixels[index + 2] = 238;
                pixels[index + 3] = 255;
                let check_a = (x as i32 - (y as i32 - 5)).abs() <= 1
                    && (9..=15).contains(&x)
                    && (14..=20).contains(&y);
                let check_b = ((x as i32 + y as i32) - 35).abs() <= 1
                    && (14..=24).contains(&x)
                    && (10..=21).contains(&y);
                if check_a || check_b {
                    pixels[index] = 255;
                    pixels[index + 1] = 255;
                    pixels[index + 2] = 255;
                }
            }
        }
    }
    Image::new_owned(pixels, size, size)
}
