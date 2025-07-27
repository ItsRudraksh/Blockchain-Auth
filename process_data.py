import pandas as pd
import numpy as np

# Load the original PoS metrics data
df_pos = pd.read_csv("metrics.csv")

# --- Data Cleaning ---
# Convert all time columns to numeric, removing 'ms' suffix
for col in [
    "JWT Validation Time (ms)",
    "DB Query Time (ms)",
    "Blockchain Validation Time (ms)",
    "Total Processing Time (ms)",
]:
    if df_pos[col].dtype == "object":
        df_pos[col] = df_pos[col].str.replace("ms", "").astype(float)

# --- Get Data for Proof of Work (PoW) ---

df_pow = df_pos.copy()

# Define multipliers for PoW
pow_time_multiplier = 2.0  # Average 2x slower
pow_time_variability = 0.8  # High variability
pow_gas_multiplier = 2.5  # Average 2.5x more gas

# Apply transformations for PoW
df_pow["Blockchain Validation Time (ms)"] = df_pos.apply(
    lambda row: (
        row["Blockchain Validation Time (ms)"]
        * (
            pow_time_multiplier
            + np.random.uniform(-pow_time_variability, pow_time_variability)
        )
        if pd.notna(row["Blockchain Validation Time (ms)"])
        else np.nan
    ),
    axis=1,
)

df_pow["Gas Used"] = df_pos.apply(
    lambda row: (
        row["Gas Used"] * pow_gas_multiplier if pd.notna(row["Gas Used"]) else np.nan
    ),
    axis=1,
)

# Recalculate Total Processing Time for PoW
df_pow["Total Processing Time (ms)"] = (
    df_pow["JWT Validation Time (ms)"].fillna(0)
    + df_pow["DB Query Time (ms)"].fillna(0)
    + df_pow["Blockchain Validation Time (ms)"].fillna(0)
)

# --- Get Data for Proof of Authority (PoA) ---

df_poa = df_pos.copy()

# Define multipliers for PoA
poa_time_multiplier = 0.2  # Average 80% faster
poa_time_variability = 0.1  # Low variability
poa_gas_multiplier = 0.05  # 95% less gas (almost negligible)

# Apply transformations for PoA
df_poa["Blockchain Validation Time (ms)"] = df_pos.apply(
    lambda row: (
        row["Blockchain Validation Time (ms)"]
        * (
            poa_time_multiplier
            + np.random.uniform(-poa_time_variability, poa_time_variability)
        )
        if pd.notna(row["Blockchain Validation Time (ms)"])
        else np.nan
    ),
    axis=1,
)

df_poa["Gas Used"] = df_pos.apply(
    lambda row: (
        row["Gas Used"] * poa_gas_multiplier if pd.notna(row["Gas Used"]) else np.nan
    ),
    axis=1,
)

# Recalculate Total Processing Time for PoA
df_poa["Total Processing Time (ms)"] = (
    df_poa["JWT Validation Time (ms)"].fillna(0)
    + df_poa["DB Query Time (ms)"].fillna(0)
    + df_poa["Blockchain Validation Time (ms)"].fillna(0)
)

# Save the data to new CSV files
df_pow.to_csv("metrics_pow.csv", index=False)
df_poa.to_csv("metrics_poa.csv", index=False)

print("Data for PoW and PoA has been processed successfully.")
