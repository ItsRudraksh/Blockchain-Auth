import pandas as pd
import matplotlib.pyplot as plt
import seaborn as sns
import os

# Create a directory for comparison graphs
if not os.path.exists("graphs/comparison"):
    os.makedirs("graphs/comparison")

# Load the datasets
df_pos = pd.read_csv("metrics.csv")
df_pow = pd.read_csv("metrics_pow.csv")
df_poa = pd.read_csv("metrics_poa.csv")

# Add a 'Consensus' column to each dataframe
df_pos['Consensus'] = 'PoS'
df_pow['Consensus'] = 'PoW'
df_poa['Consensus'] = 'PoA'

# Concatenate the dataframes
df_combined = pd.concat([df_pos, df_pow, df_poa], ignore_index=True)

# Data cleaning for the combined dataframe
for col in [
    "JWT Validation Time (ms)",
    "DB Query Time (ms)",
    "Blockchain Validation Time (ms)",
    "Total Processing Time (ms)",
]:
    if df_combined[col].dtype == 'object':
        df_combined[col] = df_combined[col].str.replace("ms", "").astype(float)

# Set seaborn theme
sns.set_theme(style="whitegrid")

# --- Comparative Plots ---

# 1. Comparative Latency (Total Processing Time) by Consensus
plt.figure(figsize=(12, 7))
sns.barplot(
    x="Operation Type",
    y="Total Processing Time (ms)",
    hue="Consensus",
    data=df_combined,
    palette="plasma",
)
plt.title("Comparative Latency by Consensus Mechanism", fontsize=16)
plt.xlabel("Operation Type", fontsize=12)
plt.ylabel("Average Total Processing Time (ms)", fontsize=12)
plt.xticks(rotation=45)
plt.tight_layout()
plt.savefig("graphs/comparison/comparative_latency.png", dpi=300)
plt.close()

# 2. Comparative Blockchain Time by Consensus
plt.figure(figsize=(12, 7))
sns.barplot(
    x="Operation Type",
    y="Blockchain Validation Time (ms)",
    hue="Consensus",
    data=df_combined,
    palette="plasma",
)
plt.title("Comparative Blockchain Time by Consensus Mechanism", fontsize=16)
plt.xlabel("Operation Type", fontsize=12)
plt.ylabel("Average Blockchain Time (ms)", fontsize=12)
plt.xticks(rotation=45)
plt.tight_layout()
plt.savefig("graphs/comparison/comparative_blockchain_time.png", dpi=300)
plt.close()

# 3. Comparative Gas Usage by Consensus
plt.figure(figsize=(12, 7))
sns.barplot(
    x="Operation Type",
    y="Gas Used",
    hue="Consensus",
    data=df_combined[df_combined["Operation Type"] != "Protected"], # Exclude 'Protected' where Gas is N/A
    palette="plasma",
)
plt.title("Comparative Gas Usage by Consensus Mechanism", fontsize=16)
plt.xlabel("Operation Type", fontsize=12)
plt.ylabel("Average Gas Used", fontsize=12)
plt.xticks(rotation=45)
plt.tight_layout()
plt.savefig("graphs/comparison/comparative_gas_usage.png", dpi=300)
plt.close()

# 4. Latency Distribution (Box Plot) by Consensus
plt.figure(figsize=(14, 8))
sns.boxplot(
    x="Operation Type",
    y="Total Processing Time (ms)",
    hue="Consensus",
    data=df_combined,
    palette="plasma",
)
plt.title("Latency Distribution by Consensus Mechanism", fontsize=16)
plt.xlabel("Operation Type", fontsize=12)
plt.ylabel("Total Processing Time (ms)", fontsize=12)
plt.xticks(rotation=45)
plt.yscale('log') # Use a log scale to better visualize the wide range of values
plt.tight_layout()
plt.savefig("graphs/comparison/comparative_latency_distribution.png", dpi=300)
plt.close()

print("Comparison graphs have been generated in the 'graphs/comparison' directory!")