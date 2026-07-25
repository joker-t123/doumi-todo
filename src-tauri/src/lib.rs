mod commands;
mod db;
mod error;
mod models;
mod platform;
mod point_reminders;
mod schedule_series;
mod schedule_series_db;
mod scheduler;
mod window_frame;

use std::sync::atomic::Ordering;

use tauri::{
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
            commands::delete_activity_records,
            commands::clear_activity_records,
            commands::list_schedule_series,
            commands::save_schedule_series,
            commands::save_schedule_occurrence,
            commands::delete_schedule_item,
            commands::list_calendar_entries,
            commands::skip_calendar_entry,
            commands::get_settings,
            commands::save_settings,
            commands::list_point_reminders,
            commands::save_point_reminder,
            commands::delete_point_reminder,
            commands::list_point_occurrences,
            commands::get_current_point_reminder,
            commands::respond_point_reminder,
            commands::set_point_reminder_interaction,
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

/// 使用应用品牌图标创建系统托盘，并绑定打开、暂停提醒和退出操作。
fn setup_tray(app: &tauri::AppHandle) -> tauri::Result<()> {
    let open = MenuItem::with_id(app, "open", "打开豆米", true, None::<&str>)?;
    let pause = MenuItem::with_id(app, "pause", "暂停 / 恢复提醒", true, None::<&str>)?;
    let quit = MenuItem::with_id(app, "quit", "退出豆米", true, None::<&str>)?;
    let menu = Menu::with_items(app, &[&open, &pause, &quit])?;
    let mut tray_builder = TrayIconBuilder::new();
    if let Some(icon) = app.default_window_icon() {
        tray_builder = tray_builder.icon(icon.clone());
    }
    tray_builder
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
