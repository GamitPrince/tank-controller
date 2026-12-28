/*
 * Measure the 4-20 mA level loops once per period (S-175).
 *
 * One thread measures all inputs in one round and gives each loop the result
 * of its own channel. Like the temperature sampler (S-172) it is below the
 * contact sampler (S-170) and the scan service (S-059), and holds the lock only
 * while it hands the results over.
 *
 * Its rounds start right after the scans. A round takes most of the period, so
 * the next scan finds values that are one period old.
 *
 * A loop that starts or stops being a fault is logged once, with the reason.
 *
 * Read only: the thread takes readings and drives nothing. There is one thread,
 * so at most one sampler runs at a time.
 */

#ifndef TANK_APP_LEVEL_SAMPLER_H_
#define TANK_APP_LEVEL_SAMPLER_H_

#include <stddef.h>
#include <stdint.h>

#include <zephyr/kernel.h>

#include "ad4111_spi.h"
#include "loop_level.h"

/* Measure every input once; see tank_ad4111_spi_round(). */
typedef void (*tank_loop_round_fn)(struct tank_ad4111_result *by_channel);

struct tank_level_sampler_config {
	struct tank_loop_level *levels;
	size_t count;
	/* Held while the loops take their results. Whoever reads them takes it too. */
	struct k_mutex *lock;
	tank_loop_round_fn measure;
	uint32_t period_ms;
};

struct tank_level_sampler_stats {
	uint32_t rounds;
	/* Rounds missed because the thread ran late. */
	uint32_t late;
	uint32_t longest_round_ms;
	/* Loops reported as a fault, added up over all rounds. */
	uint32_t faults;
};

/* Treat the fields as private; read the counters through stats. */
struct tank_level_sampler {
	struct tank_level_sampler_config cfg;
	struct k_thread thread;
	k_tid_t tid;
	struct k_timer timer;
	atomic_t stopping;
	struct tank_level_sampler_stats stats;
};

/*
 * Start measuring: the first round when the thread first runs, then one every
 * period_ms. What cfg points to must stay valid while it runs.
 * Returns 0, -EINVAL, or -EALREADY when a sampler is already running.
 */
int tank_level_sampler_start(struct tank_level_sampler *s,
			     const struct tank_level_sampler_config *cfg);

/* Stop after the current round and wait for the thread to end. Returns 0, or
 * -EINVAL when s is not running.
 */
int tank_level_sampler_stop(struct tank_level_sampler *s);

/* The sampler's counters, or NULL when s is NULL. */
const struct tank_level_sampler_stats *tank_level_sampler_stats(const struct tank_level_sampler *s);

#endif /* TANK_APP_LEVEL_SAMPLER_H_ */
