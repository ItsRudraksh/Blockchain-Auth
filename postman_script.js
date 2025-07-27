//==== SIGNUP, LOGIN, PROTECTED, LOGOUT ===//
try {
    var responseData = pm.response.json();
    var metrics = pm.collectionVariables.get("metrics") || "[]";
    var metricsArray = JSON.parse(metrics);

    // The server now provides these fields directly, so we use them.
    metricsArray.push({
        "Request ID": responseData["Request ID"],
        "Operation Type": responseData["Operation Type"],
        "JWT Validation Time (ms)": responseData["JWT Validation Time (ms)"],
        "DB Query Time (ms)": responseData["DB Query Time (ms)"],
        "Blockchain Validation Time (ms)": responseData["Blockchain Validation Time (ms)"],
        "Gas Used": responseData["Gas Used"],
        "Total Processing Time (ms)": responseData["Total Processing Time (ms)"],
        "Status Code": responseData["Status Code"],
        "Timestamp": responseData["Timestamp"]
    });

    pm.collectionVariables.set("metrics", JSON.stringify(metricsArray, null, 2));

    // Special handling for Login to set the authToken
    if (responseData["Operation Type"] === "Login" && pm.cookies.has('token')) {
        pm.collectionVariables.set("authToken", pm.cookies.get('token'));
    }

} catch (e) {
    console.log("Error parsing response or processing metrics:", e);
}

//=== EXPORT METRICS ===//
var metrics = pm.collectionVariables.get("metrics") || "[]";
var metricsArray = JSON.parse(metrics);

// Convert to CSV
var csv = "Request ID,Operation Type,JWT Validation Time (ms),DB Query Time (ms),Blockchain Validation Time (ms),Gas Used,Total Processing Time (ms),Status Code,Timestamp\n";

metricsArray.forEach(function (item) {
    const cleanValue = (value, defaultValue = 0) => {
        if (value === undefined || value === null || String(value).toLowerCase() === "n/a") {
            return defaultValue;
        }
        if (typeof value === 'string') {
            return value.replace(/ms/g, '');
        }
        return value;
    };

    csv += [
        item["Request ID"] || "",
        item["Operation Type"] || "",
        cleanValue(item["JWT Validation Time (ms)"]),
        cleanValue(item["DB Query Time (ms)"]),
        cleanValue(item["Blockchain Validation Time (ms)"]),
        cleanValue(item["Gas Used"]),
        cleanValue(item["Total Processing Time (ms)"]),
        item["Status Code"] || "",
        item["Timestamp"] || ""
    ].join(",") + "\n";
});

console.log("--- METRICS CSV ---");
console.log(csv);

// Create a summary of gas usage
var totalGasUsed = 0;
var operationCounts = { "Signup": 0, "Login": 0, "Protected": 0, "Logout": 0 };
var operationGasUsed = { "Signup": 0, "Login": 0, "Protected": 0, "Logout": 0 };

metricsArray.forEach(function (item) {
    let opType = item["Operation Type"];
    if (opType && operationCounts.hasOwnProperty(opType)) {
        var gas = item["Gas Used"];
        if (gas === undefined || gas === null || String(gas).toLowerCase() === "n/a" || isNaN(parseInt(gas))) {
            gas = 0;
        } else {
            gas = parseInt(gas);
        }

        totalGasUsed += gas;
        operationCounts[opType]++;
        operationGasUsed[opType] += gas;
    }
});

console.log("\n\n--- GAS USAGE SUMMARY ---");
console.log("======================\n");
console.log("Total Gas Used: " + totalGasUsed);
console.log("Estimated ETH Cost (@ 20 Gwei): " + (totalGasUsed * 20 / 1e9) + " ETH\n");

for (var op in operationCounts) {
    if (operationCounts[op] > 0) {
        var avgGas = (operationGasUsed[op] / operationCounts[op]).toFixed(2);
        console.log(op + " Operations: " + operationCounts[op]);
        console.log("  - Total Gas: " + operationGasUsed[op]);
        console.log("  - Average Gas: " + (isNaN(avgGas) ? 0 : avgGas));
        console.log("  - Estimated ETH Cost: " + (operationGasUsed[op] * 20 / 1e9).toFixed(6) + " ETH\n");
    }
}

// Calculate remaining ETH
var initialETH = 0.0906;
var usedETH = totalGasUsed * 20 / 1e9;
var remainingETH = initialETH - usedETH;

console.log("--- REMAINING ETH ---");
console.log("===================\n");
console.log("Initial ETH: " + initialETH);
console.log("Used ETH: " + usedETH.toFixed(6));
console.log("Remaining ETH: " + remainingETH.toFixed(6));
console.log("Remaining Percentage: " + ((remainingETH / initialETH) * 100).toFixed(2) + "%");