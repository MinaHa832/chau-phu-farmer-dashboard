function makeWeatherUrl() {
  const url = new URL("https://api.open-meteo.com/v1/forecast");
  url.search = new URLSearchParams({
    latitude: "10.475",
    longitude: "105.158",
    current: "temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,rain,weather_code,wind_speed_10m,wind_direction_10m",
    hourly: "temperature_2m,precipitation_probability,precipitation,rain",
    daily: "weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max",
    forecast_days: "7",
    timezone: "Asia/Ho_Chi_Minh",
  }).toString();
  return url.toString();
}

function makeHistoryUrl(days) {
  const localNow = new Date(Date.now() + 7 * 60 * 60 * 1000);
  const endDate = new Date(Date.UTC(localNow.getUTCFullYear(), localNow.getUTCMonth(), localNow.getUTCDate() - 1));
  const startDate = new Date(Date.UTC(endDate.getUTCFullYear(), endDate.getUTCMonth(), endDate.getUTCDate() - (days - 1)));
  const url = new URL("https://archive-api.open-meteo.com/v1/archive");
  url.search = new URLSearchParams({
    latitude: "10.475",
    longitude: "105.158",
    start_date: startDate.toISOString().slice(0, 10),
    end_date: endDate.toISOString().slice(0, 10),
    hourly: "temperature_2m,relative_humidity_2m,precipitation,weather_code",
    timezone: "Asia/Ho_Chi_Minh",
  }).toString();
  return { url: url.toString(), start: startDate.toISOString().slice(0, 10), end: endDate.toISOString().slice(0, 10) };
}

async function getJson(url) {
  // Preserve the provider/query and JSON contract. One idempotent retry fits
  // inside the existing 30s function limit; missing observations remain errors.
  const deadline = Date.now() + 28000;
  for (let attempt = 0; attempt < 2; attempt++) {
    let status = null, retryAfterMs = 250;
    try {
      const response = await fetch(url, {
        headers: { accept: "application/json", "cache-control": "no-cache", "user-agent": "ChauPhuFarmerDashboard/1.0" },
        redirect: "follow",
        signal: AbortSignal.timeout(Math.min(15000, Math.max(1, deadline - Date.now()))),
      });
      const body = await response.text();
      status = response.status;
      if (!response.ok) {
        const retryAfter = response.headers.get("retry-after");
        if (retryAfter) {
          const seconds = Number(retryAfter);
          retryAfterMs = Math.max(250, Number.isFinite(seconds) ? seconds * 1000 : Date.parse(retryAfter) - Date.now());
          if (!Number.isFinite(retryAfterMs)) retryAfterMs = Infinity;
        }
        throw new Error("Weather provider returned " + status);
      }
      const result = JSON.parse(body);
      if (attempt) console.info("WEATHER_UPSTREAM_RETRY_RECOVERED", { attempts: 2 });
      return result;
    } catch (error) {
      const transient = status === 429 || status >= 500 ||
        (status === null && ["TypeError", "TimeoutError", "AbortError"].includes(error.name));
      if (!attempt && transient && retryAfterMs <= 2000 && Date.now() + retryAfterMs < deadline) {
        await new Promise(resolve => setTimeout(resolve, retryAfterMs));
        continue;
      }
      // Never log the URL, headers, response body, or raw provider diagnostic.
      const kind = status === null ? (["TimeoutError", "AbortError"].includes(error.name) ? "TIMEOUT" : "NETWORK_ERROR") :
        status >= 200 && status < 300 ? "INVALID_JSON" : "HTTP_ERROR";
      console.warn("WEATHER_UPSTREAM_FAILURE", { kind, httpStatus: status, attempts: attempt + 1 });
      throw error;
    }
  }
}

module.exports = { makeWeatherUrl, makeHistoryUrl, getJson };
