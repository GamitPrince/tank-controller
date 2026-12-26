/*
 * Measure the product temperatures once per period (S-172).
 *
 * One thread measures with all converters at once and gives each sensor the
 * result of its own chip select. A round takes most of a tenth of a second, so
 * the thread is below the contact sampler (S-170) and the scan service (S-059),
 * and it holds the lock only while it hands the results over.
 *
 * Its rounds come halfway between two scans. A record then carries a
 * temperature that is about half a period old, and writing the flash log does
 * not get in the way of a round.
 *
 * A sensor that starts or stops being a fault is logged once, with the reason.
 *
 * Read only: the thread takes readings and drives nothing. There is one thread,
 * so at most one sampler runs at a time.
 */

#ifndef TANK_APP_TEMPERATURE_SAMPLER_H_
#define TANK_APP_TEMPERATURE_SAMPLER_H_

#include <stddef.h>
#include <stdint.h>

#include <zephyr/kernel.h>

#include "max31865_spi.h"
#include "product_temperature.h"

/* Measure once with every converter; see tank_max31865_spi_round(). */
typedef void (*tank_temperature_round_fn)(struct tank_max31865_result *by_chip_select);

struct tank_temperature_sampler_config {
	struct tank_product_temperature *sensors;
	size_t count;
	/* Held while the sensors take their results. Whoever reads them takes it too. */
	struct k_mutex *lock;
	tank_temperature_round_fn measure;
	uint32_t period_ms;
};

struct tank_temperature_sampler_stats {
	uint32_t rounds;
	/* Rounds missed because the thread ran late. */
	uint32_t late;
	uint32_t longest_round_ms;
	/* Sensors reported as a fault, added up over all rounds. */
	uint32_t faults;
};

/* Treat the fields as private; read the counters through stats. */
struct tank_temperature_sampler {
	struct tank_temperature_sampler_config cfg;
	struct k_thread thread;
	k_tid_t tid;
	struct k_timer timer;
	atomic_t stopping;
	struct tank_temperature_sampler_stats stats;
};

/*
 * Start measuring: the first round half a period after the thread first runs,
 * then one every period_ms. What cfg points to must stay valid while it runs.
 * Returns 0, -EINVAL, or -EALREADY when a sampler is already running.
 */
int tank_temperature_sampler_start(struct tank_temperature_sampler *s,
				   const struct tank_temperature_sampler_config *cfg);

/* Stop after the current round and wait for the thread to end. Returns 0, or
 * -EINVAL when s is not running.
 */
int tank_temperature_sampler_stop(struct tank_temperature_sampler *s);

/* The sampler's counters, or NULL when s is NULL. */
const struct tank_temperature_sampler_stats *
tank_temperature_sampler_stats(const struct tank_temperature_sampler *s);

#endif /* TANK_APP_TEMPERATURE_SAMPLER_H_ */
