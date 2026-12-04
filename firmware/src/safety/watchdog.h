/*
 * SPDX-License-Identifier: Apache-2.0
 * Copyright (c) 2026 Tank-AI Contributors
 *
 * Watchdog module for FRDM-MCXN947 safety monitoring.
 * Per ADR-0003 safety layer: watchdog detects thread hang and triggers
 * a hardware reset if the main loop does not feed it within the timeout.
 */

#ifndef TANK_WATCHDOG_H
#define TANK_WATCHDOG_H

#include <stdint.h>
#include <zephyr/kernel.h>

/*
 * Initialize the watchdog timer.
 * Must be called once at boot before entering the main loop.
 * On timeout (no feed call), triggers a warm system reset.
 *
 * Returns:
 *   0 on success
 *   < 0 on error (watchdog device not available, Kconfig disabled)
 */
int watchdog_init(void);

/*
 * Feed the watchdog (reset its timer).
 * Must be called once per scan iteration (every 1 s) to prevent timeout.
 * Call after scan record is committed to flash log to ensure data safety
 * before a timeout can occur.
 *
 * Returns:
 *   0 on success
 *   < 0 on error (watchdog not initialized or device error)
 */
int watchdog_feed(void);

#endif /* TANK_WATCHDOG_H */
