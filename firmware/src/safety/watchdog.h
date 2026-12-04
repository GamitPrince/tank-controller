/*
 * Watchdog supervisor logic for the FRDM-MCXN947 (S-123, P1-25).
 *
 * Per ADR-0003 safety layer, this module is status-only bookkeeping: it tracks
 * when the scan loop last fed the watchdog and decides whether the feed
 * deadline has passed. It holds no hardware handle and takes the clock as a
 * parameter, so it is pure and host-testable on native_sim, the same shape as
 * the other read-only modules (e.g. max31865 decode).
 *
 * The silicon watchdog that actually resets the MCU on a missed feed, and the
 * safe-state idle sequence after that reset, are wired in the FRDM board layer
 * with the EE's pin mapping and the board overlay (board bring-up, deferred
 * like the real SPI and GPIO reads). This supervisor is what that wiring feeds,
 * and what the unit tests exercise.
 */

#ifndef TANK_SAFETY_WATCHDOG_H_
#define TANK_SAFETY_WATCHDOG_H_

#include <stdbool.h>
#include <stdint.h>

/*
 * Default supervision window. The scan loop feeds once per second (S-059), so
 * 30 s is a wide margin that still catches a hung scan thread (tech lead,
 * S-123). The board layer programs the silicon watchdog to the same value.
 */
#define TANK_WATCHDOG_DEFAULT_TIMEOUT_MS 30000U

struct tank_watchdog {
	bool armed;
	uint32_t timeout_ms;
	int64_t last_feed_ms;
};

/*
 * Arm the supervisor with a feed window of timeout_ms, counting from now_ms.
 * Returns 0, or -EINVAL when wd is NULL or timeout_ms is 0.
 */
int tank_watchdog_init(struct tank_watchdog *wd, uint32_t timeout_ms, int64_t now_ms);

/*
 * Record a feed at now_ms, resetting the window. Returns 0, -EINVAL when wd is
 * NULL, or -EAGAIN when the supervisor is not armed.
 */
int tank_watchdog_feed(struct tank_watchdog *wd, int64_t now_ms);

/*
 * True when armed and the window has elapsed since the last feed: on the real
 * board the silicon has reset the MCU by now. False when not armed.
 */
bool tank_watchdog_expired(const struct tank_watchdog *wd, int64_t now_ms);

/*
 * Milliseconds left in the window at now_ms: the full window right after a
 * feed, 0 once the deadline has passed, and -1 when wd is NULL or not armed.
 */
int64_t tank_watchdog_time_to_expiry(const struct tank_watchdog *wd, int64_t now_ms);

#endif /* TANK_SAFETY_WATCHDOG_H_ */
