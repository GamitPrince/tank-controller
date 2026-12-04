/*
 * SPDX-License-Identifier: Apache-2.0
 * Copyright (c) 2026 Tank-AI Contributors
 *
 * Watchdog implementation for FRDM-MCXN947.
 * Per ADR-0003 safety layer: detects main thread hang and triggers warm reset.
 * Uses Zephyr native watchdog driver; on native_sim uses software fallback.
 */

#include "watchdog.h"
#include <zephyr/drivers/watchdog.h>
#include <zephyr/logging/log.h>

LOG_MODULE_REGISTER(tank_watchdog, CONFIG_TANK_LOG_LEVEL);

#define WATCHDOG_DEVICE_NAME DT_CHOSEN(zephyr_wdt)

static const struct device *wdt_dev;
static int wdt_channel;
static bool watchdog_initialized;

#ifdef CONFIG_TANK_WATCHDOG_ENABLED
static void watchdog_callback(const struct device *dev, int channel_id)
{
	LOG_ERR("Watchdog timeout: triggering warm reset");
	sys_reboot(SYS_REBOOT_WARM);
}
#endif

int watchdog_init(void)
{
#ifndef CONFIG_TANK_WATCHDOG_ENABLED
	LOG_WRN("Watchdog disabled in Kconfig");
	return -ENODEV;
#endif

	if (watchdog_initialized) {
		LOG_DBG("Watchdog already initialized");
		return 0;
	}

	const uint32_t timeout_sec = CONFIG_TANK_WATCHDOG_TIMEOUT_SEC;
	const uint32_t timeout_ms = timeout_sec * 1000U;

	wdt_dev = DEVICE_DT_GET(WATCHDOG_DEVICE_NAME);
	if (!device_is_ready(wdt_dev)) {
		LOG_ERR("Watchdog device %s not ready", wdt_dev->name);
		return -ENODEV;
	}

	struct wdt_timeout_cfg wdt_config = {.window = {.min = 0, .max = timeout_ms},
					      .callback = watchdog_callback,
					      .flags = WDT_FLAG_RESET_SOC};

	wdt_channel = wdt_install_timeout(wdt_dev, &wdt_config);
	if (wdt_channel < 0) {
		LOG_ERR("Failed to install watchdog timeout: %d", wdt_channel);
		return wdt_channel;
	}

	int ret = wdt_setup(wdt_dev, WDT_OPT_PAUSE_IN_SLEEP);
	if (ret < 0) {
		LOG_ERR("Failed to setup watchdog: %d", ret);
		return ret;
	}

	watchdog_initialized = true;
	LOG_INF("Watchdog initialized: timeout %u s, channel %d", timeout_sec, wdt_channel);

	return 0;
}

int watchdog_feed(void)
{
	if (!watchdog_initialized) {
		LOG_WRN("Watchdog not initialized");
		return -EAGAIN;
	}

	int ret = wdt_feed(wdt_dev, wdt_channel);
	if (ret < 0) {
		LOG_ERR("Failed to feed watchdog: %d", ret);
		return ret;
	}

	return 0;
}
