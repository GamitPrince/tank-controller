/*
 * ztest suite for the application boot (S-060) on native_sim's flash
 * simulator: every Phase 1 input is set up from the signal-list tables in
 * scan order, scans start without any network, an unsampled input is never
 * given a value, a change of the contacts (S-170), an alarm that comes and goes
 * between two records (S-171), the measured temperatures (S-172) and the
 * measured levels (S-175) reach the log, and bad configuration is refused.
 */

#include <errno.h>
#include <string.h>

#include <zephyr/kernel.h>
#include <zephyr/ztest.h>

#include "scan_gen.h"
#include "tank_app.h"

#define RING_SECTORS 16U
#define PERIOD_MS 50U
#define RUN_MS 120U
#define AGREEMENT_MS 1000U
#define PHASE1_LEVELS 2U
#define PHASE1_TEMPERATURES 6U
#define PHASE1_CONTACTS 15U
#define FIRST_CONTACT (PHASE1_LEVELS + PHASE1_TEMPERATURES)
#define FIRST_EQUIPMENT_ID 3021U
#define CONTACT_PERIOD_MS 10U
/* Longer than the equipment contacts' 5 s debounce. */
#define CONTACTS_SETTLE_MS 5500U
/* The application's record period. */
#define RECORD_MS 1000U
/* The shortest alarm that must be reported: the 200 ms debounce and a sample. */
#define SHORT_ALARM_MS 210U
/* Alarms start at this many moments, spread evenly over a second. */
#define MOMENTS 10U
#define ALARM_EVERY_MS 3000U
/* The signal list's one second, after the first round at half of it. */
#define TEMPERATURES_SETTLE_MS 1100U
#define MISSING_CHIP_SELECT 3U
#define CENTI_DEGC_TOLERANCE 2
#define LEVEL_ROUNDS 5U

static const uint16_t scan_order[] = {1001, 1002, 2001, 2002, 2003, 2004, 2005, 2006,
				      3001, 3002, 3011, 3012, 3013, 3014, 3015, 3016,
				      3021, 3022, 3023, 3024, 3025, 3026, 3027};

static uint8_t boot_id[TANK_BOOT_ID_LEN];
static struct tank_app app;
static struct tank_log_item item;

static struct tank_app_config config(void)
{
	return (struct tank_app_config){.boot_id = boot_id,
					.log = scan_gen_log_config(RING_SECTORS),
					.scan_period_ms = PERIOD_MS,
					.clock_agreement_limit_ms = AGREEMENT_MS};
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	scan_gen_erase();
	for (uint8_t i = 0U; i < TANK_BOOT_ID_LEN; i++) {
		boot_id[i] = (uint8_t)(0xA0U + i);
	}
}

static void after_each(void *fixture)
{
	ARG_UNUSED(fixture);
	(void)tank_app_stop(&app);
}

ZTEST_SUITE(app_tank_app, NULL, NULL, before_each, after_each, NULL);

ZTEST(app_tank_app, test_every_input_is_set_up_in_scan_order)
{
	const struct tank_app_config cfg = config();
	const struct tank_scan_sources *src;

	zassert_ok(tank_app_start(&app, &cfg));
	src = tank_app_sources(&app);
	zassert_equal(src->level_count, PHASE1_LEVELS);
	zassert_equal(src->temperature_count, PHASE1_TEMPERATURES);
	zassert_equal(src->contact_count, PHASE1_CONTACTS);
	zassert_equal(src->level_count + src->temperature_count + src->contact_count,
		      ARRAY_SIZE(scan_order));
}

ZTEST(app_tank_app, test_scans_start_with_no_network_and_carry_no_made_up_value)
{
	const struct tank_app_config cfg = config();
	uint32_t scans = 0U;

	zassert_ok(tank_app_start(&app, &cfg));
	k_msleep(RUN_MS);
	zassert_ok(tank_app_stop(&app));

	while (tank_flash_log_read_next(&app.log, &item) == 0) {
		zassert_equal(item.kind, TANK_LOG_ITEM_SCAN);
		zassert_mem_equal(item.scan.boot_id, boot_id, TANK_BOOT_ID_LEN);
		zassert_equal(item.scan.sl, 1U);
		zassert_false(item.scan.tk, "no clock sync yet");
		zassert_equal(item.scan.count, ARRAY_SIZE(scan_order));
		for (uint8_t i = 0U; i < item.scan.count; i++) {
			zassert_equal(item.scan.r[i].id, scan_order[i]);
			zassert_false(item.scan.r[i].has_val, "signal %u was never sampled",
				      item.scan.r[i].id);
		}
		scans++;
	}
	zassert_true(scans >= RUN_MS / PERIOD_MS, "only %u scans", scans);
}

static bool contacts_closed;

static int sample_test_contact(struct tank_level_switch *sw, uint32_t now_ms)
{
	return tank_level_switch_sample(sw, contacts_closed, now_ms);
}

static const struct tank_scan *newest_logged_scan(void)
{
	static struct tank_log_item newest;

	newest.scan.count = 0U;
	while (tank_flash_log_read_next(&app.log, &item) == 0) {
		newest = item;
	}
	zassert_equal(newest.scan.count, ARRAY_SIZE(scan_order));
	return &newest.scan;
}

/* Closed contacts mean running equipment and quiet alarms, open ones the reverse. */
static void check_newest_logged_contacts(bool closed)
{
	const struct tank_scan *newest = newest_logged_scan();

	for (size_t i = FIRST_CONTACT; i < newest->count; i++) {
		const struct tank_scan_reading *r = &newest->r[i];

		zassert_equal(r->q, TANK_QUALITY_GOOD, "signal %u", r->id);
		zassert_equal(r->val, ((r->id >= FIRST_EQUIPMENT_ID) == closed) ? 1 : 0,
			      "signal %u", r->id);
	}
}

ZTEST(app_tank_app, test_a_change_of_the_contacts_reaches_the_log)
{
	struct tank_app_config cfg = config();

	cfg.sample_contact = sample_test_contact;
	cfg.contact_period_ms = CONTACT_PERIOD_MS;
	contacts_closed = false;
	zassert_ok(tank_app_start(&app, &cfg));
	k_msleep(CONTACTS_SETTLE_MS);
	check_newest_logged_contacts(false);

	contacts_closed = true;
	k_msleep(CONTACTS_SETTLE_MS);
	tank_app_log_progress(&app);
	zassert_ok(tank_app_stop(&app));
	check_newest_logged_contacts(true);
}

static bool every_alarm_is_reported(const struct tank_scan *scan)
{
	for (size_t i = FIRST_CONTACT; i < scan->count; i++) {
		const struct tank_scan_reading *r = &scan->r[i];

		if ((r->id < FIRST_EQUIPMENT_ID) &&
		    ((r->q != TANK_QUALITY_GOOD) || (r->val != 1))) {
			return false;
		}
	}
	return true;
}

ZTEST(app_tank_app, test_a_short_alarm_is_in_the_log_whenever_it_starts)
{
	struct tank_app_config cfg = config();
	uint32_t opened_at[MOMENTS];
	uint32_t records[MOMENTS] = {0U};

	cfg.scan_period_ms = RECORD_MS;
	cfg.sample_contact = sample_test_contact;
	cfg.contact_period_ms = CONTACT_PERIOD_MS;
	contacts_closed = true;
	zassert_ok(tank_app_start(&app, &cfg));
	k_msleep(CONTACTS_SETTLE_MS);
	for (size_t i = 0U; i < MOMENTS; i++) {
		opened_at[i] = k_uptime_get_32();
		contacts_closed = false;
		k_msleep(SHORT_ALARM_MS);
		contacts_closed = true;
		k_msleep(ALARM_EVERY_MS + RECORD_MS / MOMENTS - SHORT_ALARM_MS);
	}
	zassert_ok(tank_app_stop(&app));

	while (tank_flash_log_read_next(&app.log, &item) == 0) {
		for (size_t i = 0U; i < MOMENTS; i++) {
			if ((item.scan.up_ms - opened_at[i] < ALARM_EVERY_MS) &&
			    every_alarm_is_reported(&item.scan)) {
				records[i]++;
			}
		}
	}
	for (size_t i = 0U; i < MOMENTS; i++) {
		zassert_within(records[i], 2U, 1U, "alarm %zu is in %u records", i, records[i]);
	}
}

/* What CS1 to CS6 measure: 10, 40, 70, 100, 130 and 160 degC. */
static const float test_ohms[] = {103.9025f, 115.5408f, 127.0751f, 138.5055f, 149.8319f, 161.0544f};
static const int32_t test_centi_degc[] = {1000, 4000, 7000, 10000, 13000, 16000};
static uint32_t rounds_measured;

static void measure_test_temperatures(struct tank_max31865_result *by_chip_select)
{
	rounds_measured++;
	memset(by_chip_select, 0, TANK_MAX31865_RESULTS * sizeof(*by_chip_select));
	for (size_t i = 0U; i < ARRAY_SIZE(test_ohms); i++) {
		by_chip_select[i + 1U].reading = (struct tank_max31865_reading){
		    .resistance_ohms = test_ohms[i], .raw_code15 = 10000U};
	}
	by_chip_select[MISSING_CHIP_SELECT] =
	    (struct tank_max31865_result){.err = -EIO, .reading = {.fault_bit = true}};
}

ZTEST(app_tank_app, test_the_measured_temperatures_reach_the_log)
{
	struct tank_app_config cfg = config();
	const struct tank_scan *newest;

	cfg.measure_temperatures = measure_test_temperatures;
	zassert_ok(tank_app_start(&app, &cfg));
	k_msleep(TEMPERATURES_SETTLE_MS);
	tank_app_log_progress(&app);
	zassert_ok(tank_app_stop(&app));
	rounds_measured = 0U;
	k_msleep(TEMPERATURES_SETTLE_MS);
	zassert_equal(rounds_measured, 0U, "stopped with the application");

	newest = newest_logged_scan();
	for (size_t i = 0U; i < PHASE1_TEMPERATURES; i++) {
		const struct tank_scan_reading *r = &newest->r[PHASE1_LEVELS + i];

		if (i + 1U == MISSING_CHIP_SELECT) {
			zassert_equal(r->q, TANK_QUALITY_FAULT, "signal %u", r->id);
			zassert_false(r->has_val, "signal %u", r->id);
			continue;
		}
		zassert_equal(r->q, TANK_QUALITY_GOOD, "signal %u", r->id);
		zassert_within(r->val, test_centi_degc[i], CENTI_DEGC_TOLERANCE, "signal %u",
			       r->id);
	}
}

static void measure_test_loops(struct tank_ad4111_result *by_channel)
{
	rounds_measured++;
	memset(by_channel, 0, TANK_AD4111_RESULTS * sizeof(*by_channel));
	by_channel[1].reading = (struct tank_ad4111_reading){.channel = 1U, .current_ma = 12.5f};
	by_channel[2] =
	    (struct tank_ad4111_result){.err = -EIO, .reading = {.channel = 2U, .not_ready = true}};
}

ZTEST(app_tank_app, test_the_measured_levels_reach_the_log)
{
	struct tank_app_config cfg = config();
	const struct tank_scan *newest;

	cfg.measure_loops = measure_test_loops;
	cfg.loop_period_ms = PERIOD_MS;
	rounds_measured = 0U;
	zassert_ok(tank_app_start(&app, &cfg));
	k_msleep(LEVEL_ROUNDS * PERIOD_MS);
	tank_app_log_progress(&app);
	zassert_ok(tank_app_stop(&app));
	zassert_within(rounds_measured, LEVEL_ROUNDS, 1U);
	rounds_measured = 0U;
	k_msleep(LEVEL_ROUNDS * PERIOD_MS);
	zassert_equal(rounds_measured, 0U, "stopped with the application");

	newest = newest_logged_scan();
	zassert_equal(newest->r[0].q, TANK_QUALITY_GOOD);
	zassert_equal(newest->r[0].val, 12500, "%d", newest->r[0].val);
	zassert_equal(newest->r[1].q, TANK_QUALITY_FAULT);
	zassert_false(newest->r[1].has_val);
}

ZTEST(app_tank_app, test_scanning_goes_on_without_the_sampler)
{
	struct tank_app_config cfg = config();

	cfg.sample_contact = sample_test_contact;
	cfg.contact_period_ms = 0U;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL, "contact sampler");
	zassert_ok(tank_app_stop(&app), "the scan thread was running");

	cfg = config();
	cfg.measure_loops = measure_test_loops;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL, "level sampler");
	zassert_ok(tank_app_stop(&app), "the scan thread was running");
}

ZTEST(app_tank_app, test_a_running_app_is_not_restarted)
{
	const struct tank_app_config cfg = config();

	zassert_ok(tank_app_start(&app, &cfg));
	zassert_equal(tank_app_start(&app, &cfg), -EALREADY);
	zassert_ok(tank_app_stop(&app));
	zassert_ok(tank_app_start(&app, &cfg), "a stopped app starts again");
}

ZTEST(app_tank_app, test_bad_configuration_is_refused)
{
	struct tank_app_config cfg = config();

	zassert_equal(tank_app_start(NULL, &cfg), -EINVAL);
	zassert_equal(tank_app_start(&app, NULL), -EINVAL);
	cfg.boot_id = NULL;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL);
	cfg = config();
	cfg.clock_agreement_limit_ms = 0U;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL, "boot time");
	cfg = config();
	cfg.log.size = 0U;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL, "flash log");
	cfg = config();
	cfg.scan_period_ms = 0U;
	zassert_equal(tank_app_start(&app, &cfg), -EINVAL, "scan service");
	zassert_equal(tank_app_stop(NULL), -EINVAL);
	zassert_is_null(tank_app_sources(NULL));
}
