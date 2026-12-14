import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.linear_model import Ridge
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler


def mean_absolute_error(y_true, y_pred):
    return float(np.mean(np.abs(np.asarray(y_true) - np.asarray(y_pred))))


def root_mean_squared_error(y_true, y_pred):
    return float(np.sqrt(np.mean((np.asarray(y_true) - np.asarray(y_pred)) ** 2)))


def mean_absolute_percentage_error(y_true, y_pred):
    y_true = np.asarray(y_true)
    y_pred = np.asarray(y_pred)
    mask = y_true != 0
    if not mask.any():
        return None
    return float(np.mean(np.abs((y_true[mask] - y_pred[mask]) / y_true[mask])) * 100)


def build_features(series):
    frame = series.rename("revenue").to_frame()
    frame["lag_1"] = frame["revenue"].shift(1)
    frame["lag_7"] = frame["revenue"].shift(7)
    frame["rolling_7"] = frame["revenue"].shift(1).rolling(7).mean()
    frame["day_of_week"] = frame.index.dayofweek
    frame["day_sin"] = np.sin(2 * np.pi * frame.index.dayofweek / 7)
    frame["day_cos"] = np.cos(2 * np.pi * frame.index.dayofweek / 7)
    return frame.dropna()


def load_data(transactions_path, menus_path):
    transactions = pd.read_csv(transactions_path)
    menus = pd.read_csv(menus_path)
    required = {"kode_pesanan", "tanggal_wib", "status", "subtotal", "menu_name", "qty"}
    missing = required - set(transactions.columns)
    if missing:
        raise ValueError(f"Kolom transaksi tidak ditemukan: {', '.join(sorted(missing))}")

    valid = transactions[transactions["status"] != "Dibatalkan"].copy()
    valid["tanggal_wib"] = pd.to_datetime(valid["tanggal_wib"])
    valid["subtotal"] = pd.to_numeric(valid["subtotal"], errors="raise")
    valid["qty"] = pd.to_numeric(valid["qty"], errors="raise")

    daily = valid.groupby("tanggal_wib").agg(
        revenue=("subtotal", "sum"),
        transactions=("kode_pesanan", "nunique"),
        items=("qty", "sum"),
    )
    full_index = pd.date_range(daily.index.min(), daily.index.max(), freq="D")
    daily = daily.reindex(full_index, fill_value=0)
    daily.index.name = "date"

    menu_sales = (valid.groupby("menu_name")
                  .agg(qty=("qty", "sum"), revenue=("subtotal", "sum"))
                  .sort_values(["qty", "revenue"], ascending=False))
    menu_rows = []
    for name, row in menu_sales.iterrows():
        menu_rows.append({
            "name": str(name),
            "qty": int(row.qty),
            "revenue": int(row.revenue),
        })

    return daily, menu_rows


def evaluate_and_forecast(daily, horizon=7):
    if len(daily) < 21:
        raise ValueError("Minimal 21 hari data historis diperlukan untuk pembagian train/test dan forecast.")

    features = build_features(daily["revenue"])
    feature_columns = ["lag_1", "lag_7", "rolling_7", "day_sin", "day_cos"]
    if len(features) < 14:
        raise ValueError("Data valid kurang untuk membuat fitur lag 7 dan split kronologis.")

    test_size = min(7, max(7, len(features) // 5))
    train = features.iloc[:-test_size]
    test = features.iloc[-test_size:]

    x_train = train[feature_columns]
    y_train = train["revenue"]
    x_test = test[feature_columns]
    y_test = test["revenue"]

    ridge = make_pipeline(StandardScaler(), Ridge(alpha=1.0))
    ridge.fit(x_train, y_train)
    ridge_pred = np.maximum(ridge.predict(x_test), 0)

    baseline_pred = x_test["lag_7"].to_numpy()

    baseline_metrics = {
        "mae": mean_absolute_error(y_test, baseline_pred),
        "rmse": root_mean_squared_error(y_test, baseline_pred),
        "mape": mean_absolute_percentage_error(y_test, baseline_pred),
    }
    ridge_metrics = {
        "mae": mean_absolute_error(y_test, ridge_pred),
        "rmse": root_mean_squared_error(y_test, ridge_pred),
        "mape": mean_absolute_percentage_error(y_test, ridge_pred),
    }

    chosen_model = "ridge-regression" if ridge_metrics["mae"] < baseline_metrics["mae"] else "naive-lag-7"
    history = daily.copy()
    forecasts = []

    for offset in range(1, horizon + 1):
        next_date = history.index[-1] + pd.Timedelta(days=1)
        lag_1 = float(history["revenue"].iloc[-1])
        lag_7 = float(history["revenue"].iloc[-7])
        rolling_7 = float(history["revenue"].tail(7).mean())
        if chosen_model == "ridge-regression":
            next_features = pd.DataFrame([{
                "lag_1": lag_1,
                "lag_7": lag_7,
                "rolling_7": rolling_7,
                "day_sin": np.sin(2 * np.pi * next_date.dayofweek / 7),
                "day_cos": np.cos(2 * np.pi * next_date.dayofweek / 7),
            }])
            prediction = max(float(ridge.predict(next_features)[0]), 0)
        else:
            prediction = lag_7

        forecasts.append({
            "date": next_date.strftime("%Y-%m-%d"),
            "revenue": round(prediction),
        })
        history.loc[next_date] = [prediction, 0, 0]

    test_results = []
    for date, actual, baseline, ridge_value in zip(test.index, y_test, baseline_pred, ridge_pred):
        test_results.append({
            "date": date.strftime("%Y-%m-%d"),
            "actual": round(float(actual)),
            "naive_lag_7": round(float(baseline)),
            "ridge_regression": round(float(ridge_value)),
        })

    return {
        "period": {
            "startDate": daily.index.min().strftime("%Y-%m-%d"),
            "endDate": daily.index.max().strftime("%Y-%m-%d"),
            "days": int(len(daily)),
        },
        "split": {
            "trainDays": int(len(train)),
            "testDays": int(len(test)),
            "method": "chronological split, latest 7 days as test",
        },
        "models": {
            "naive_lag_7": baseline_metrics,
            "ridge_regression": ridge_metrics,
        },
        "chosenModel": chosen_model,
        "testResults": test_results,
        "forecast": forecasts,
    }


def main():
    project_root = Path(__file__).resolve().parents[1]
    parser = argparse.ArgumentParser(description="Forecast daily sales and evaluate a chronological baseline vs Ridge Regression.")
    parser.add_argument("--transactions", default=str(project_root / "data" / "transaksi_flat.csv"))
    parser.add_argument("--menus", default=str(project_root / "data" / "Dataset A26-CS055.csv"))
    parser.add_argument("--output", default=str(project_root / "outputs"))
    parser.add_argument("--horizon", type=int, default=7)
    args = parser.parse_args()

    daily, menu_rows = load_data(args.transactions, args.menus)
    evaluation = evaluate_and_forecast(daily, args.horizon)
    evaluation["topMenus"] = menu_rows[:5]
    evaluation["disclaimer"] = "Perkiraan berbasis data historis; bukan kepastian penjualan."

    output_dir = Path(args.output)
    output_dir.mkdir(parents=True, exist_ok=True)

    json_path = output_dir / "sales_forecast.json"
    csv_path = output_dir / "sales_forecast.csv"
    json_path.write_text(json.dumps(evaluation, ensure_ascii=False, indent=2), encoding="utf-8")
    pd.DataFrame(evaluation["forecast"]).to_csv(csv_path, index=False)

    print(json.dumps({
        "json": str(json_path),
        "csv": str(csv_path),
        "chosenModel": evaluation["chosenModel"],
        "models": evaluation["models"],
    }, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    try:
        main()
    except Exception as error:
        print(f"Forecast gagal: {error}", file=sys.stderr)
        raise
