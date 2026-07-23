use std::fmt::Display;

pub type AppResult<T> = Result<T, String>;

pub fn message(error: impl Display) -> String {
    error.to_string()
}
