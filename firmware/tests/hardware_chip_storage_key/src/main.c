/*
 * ztest suite for the storage key from the chip's secret (S-174), alone and
 * under the real device key and secure storage.
 */

#include <errno.h>
#include <string.h>

#include <psa/crypto.h>
#include <psa/internal_trusted_storage.h>
#include <zephyr/secure_storage/its/transform/aead.h>
#include <zephyr/ztest.h>

#include "chip_storage_key.h"
#include "device_key.h"
#include "fake_els.h"

#define KEY_BYTES CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_SIZE
#define THIS_CHIP 1U
#define OTHER_CHIP 2U
#define NXP_WRAPPED_KEY_MASK 0x07001FCFU
#define PUBLIC_KEY_MAX PSA_EXPORT_PUBLIC_KEY_OUTPUT_SIZE(PSA_KEY_TYPE_ECC_KEY_PAIR(0), 256U)

static const secure_storage_its_uid_t entry = {.uid = 0x01020304U,
					       .caller_id = SECURE_STORAGE_ITS_CALLER_PSA_ITS};

static psa_status_t get_key(secure_storage_its_uid_t uid, uint8_t key[KEY_BYTES])
{
	psa_status_t status;

	memset(key, 0, KEY_BYTES);
	status = secure_storage_its_transform_aead_get_key(uid, key);
	zassert_equal(fake_els.lock_depth, 0, "the lock is given back");
	zassert_equal(fake_els.unlocked_uses, 0U, "the ELS is used under the lock only");
	return status;
}

static void before_each(void *fixture)
{
	ARG_UNUSED(fixture);
	zassert_equal(psa_crypto_init(), PSA_SUCCESS);
	fake_els_reset(THIS_CHIP);
	(void)psa_destroy_key(TANK_DEVICE_KEY_ID);
	(void)psa_its_remove(TANK_DEVICE_KEY_MADE_UID);
	fake_els_reset(THIS_CHIP);
}

ZTEST_SUITE(chip_storage_key, NULL, NULL, before_each, NULL, NULL);

ZTEST(chip_storage_key, test_same_key_whatever_the_state_of_the_chip)
{
	uint8_t first[KEY_BYTES];
	uint8_t again[KEY_BYTES];

	zassert_equal(get_key(entry, first), PSA_SUCCESS);

	fake_els.syscon.ELS_KDF_MASK = NXP_WRAPPED_KEY_MASK;
	fake_els.state_counter++;
	zassert_equal(get_key(entry, again), PSA_SUCCESS);
	zassert_mem_equal(first, again, KEY_BYTES);
	zassert_equal(fake_els.syscon.ELS_KDF_MASK, NXP_WRAPPED_KEY_MASK, "put back");
}

ZTEST(chip_storage_key, test_every_entry_owner_and_chip_has_its_own_key)
{
	secure_storage_its_uid_t other_entry = entry;
	secure_storage_its_uid_t other_owner = entry;
	uint8_t key[KEY_BYTES];
	uint8_t other[KEY_BYTES];

	other_entry.uid++;
	other_owner.caller_id = SECURE_STORAGE_ITS_CALLER_PSA_CRYPTO;
	zassert_equal(get_key(entry, key), PSA_SUCCESS);
	zassert_equal(get_key(other_entry, other), PSA_SUCCESS);
	zassert_true(memcmp(key, other, KEY_BYTES) != 0);
	zassert_equal(get_key(other_owner, other), PSA_SUCCESS);
	zassert_true(memcmp(key, other, KEY_BYTES) != 0);

	fake_els_reset(OTHER_CHIP);
	zassert_equal(get_key(entry, other), PSA_SUCCESS);
	zassert_true(memcmp(key, other, KEY_BYTES) != 0);
}

/* A unit that already has its key loses it if any of this changes. */
ZTEST(chip_storage_key, test_recipe_never_changes)
{
	static const uint8_t label[] = "tank-its-v1";
	static const uint8_t message[64] = {
	    0x04,	0x03,	     0x02,	 0x01, [8] = SECURE_STORAGE_ITS_CALLER_PSA_ITS,
	    [9] = 0x80, [62] = 0x02, [63] = 0x48};
	uint8_t key[KEY_BYTES];

	zassert_equal(SECURE_STORAGE_ITS_CALLER_PSA_ITS, 0);
	zassert_equal(SECURE_STORAGE_ITS_CALLER_PSA_CRYPTO, 2);
	zassert_equal(TANK_CHIP_STORAGE_KEY_KDF_MASK, 0xFFFFFFFFU);
	zassert_equal(get_key(entry, key), PSA_SUCCESS);
	zassert_equal(fake_els.source_slot, 0U);
	zassert_equal(fake_els.props, 0x40200001U);
	zassert_mem_equal(fake_els.label, label, sizeof(label));
	zassert_mem_equal(fake_els.message, message, sizeof(message));
}

ZTEST(chip_storage_key, test_slots_are_given_back)
{
	uint8_t key[KEY_BYTES];

	for (unsigned int i = 0U; i < MCUXCLELS_KEY_SLOTS; i++) {
		zassert_equal(get_key(entry, key), PSA_SUCCESS);
		zassert_equal(fake_els_used_slots(), 0U);
	}
}

static void expect_failure(const char *what)
{
	uint8_t key[KEY_BYTES];

	fake_els.syscon.ELS_KDF_MASK = NXP_WRAPPED_KEY_MASK;
	zassert_equal(get_key(entry, key), PSA_ERROR_HARDWARE_FAILURE, "%s", what);
	zassert_equal(fake_els.syscon.ELS_KDF_MASK, NXP_WRAPPED_KEY_MASK, "%s", what);
	zassert_true(fake_els.fail_delete || fake_els_used_slots() == 0U, "%s", what);
	fake_els_reset(THIS_CHIP);
}

ZTEST(chip_storage_key, test_every_failure_is_reported)
{
	fake_els.fail_lock = true;
	expect_failure("lock");
	fake_els.fail_unlock = true;
	expect_failure("unlock");
	fake_els.fail_ckdf = true;
	expect_failure("derivation");
	fake_els.fail_hmac_start = true;
	expect_failure("hmac start");
	fake_els.fail_hmac_end = true;
	expect_failure("hmac end");
	fake_els.skip_hmac_start = true;
	expect_failure("hmac start skipped");
	fake_els.skip_hmac_end = true;
	expect_failure("hmac end skipped");
	fake_els.fail_delete = true;
	expect_failure("delete");
}

ZTEST(chip_storage_key, test_no_free_slot_is_reported)
{
	uint8_t key[KEY_BYTES];

	ARRAY_FOR_EACH(fake_els.slots, i)
	{
		fake_els.slots[i].used = true;
	}
	zassert_equal(get_key(entry, key), PSA_ERROR_HARDWARE_FAILURE);
	zassert_equal(fake_els.derivations, 0U);
}

/* The device key read from flash again, as after a restart. */
static psa_status_t read_public_key(uint8_t out[PUBLIC_KEY_MAX])
{
	size_t len;

	(void)psa_purge_key(TANK_DEVICE_KEY_ID);
	return psa_export_public_key(TANK_DEVICE_KEY_ID, out, PUBLIC_KEY_MAX, &len);
}

ZTEST(chip_storage_key, test_device_key_opens_on_its_own_chip_only)
{
	uint8_t first[PUBLIC_KEY_MAX];
	uint8_t again[PUBLIC_KEY_MAX];
	bool made;

	zassert_ok(tank_device_key_prepare(&made));
	zassert_true(made);
	zassert_equal(read_public_key(first), PSA_SUCCESS);

	(void)psa_purge_key(TANK_DEVICE_KEY_ID);
	fake_els_reset(OTHER_CHIP);
	zassert_equal(tank_device_key_prepare(&made), -EIO, "a flash copy on another chip");
	zassert_false(made, "no new identity");
	zassert_not_equal(read_public_key(again), PSA_SUCCESS);

	fake_els_reset(THIS_CHIP);
	zassert_ok(tank_device_key_prepare(&made));
	zassert_false(made);
	zassert_equal(read_public_key(again), PSA_SUCCESS);
	zassert_mem_equal(first, again, sizeof(first), "the key was left alone");
}

ZTEST(chip_storage_key, test_no_device_key_without_the_security_block)
{
	bool made;

	fake_els.fail_ckdf = true;
	zassert_equal(tank_device_key_prepare(&made), -EIO);
	zassert_false(made);

	fake_els.fail_ckdf = false;
	zassert_ok(tank_device_key_prepare(&made));
	zassert_true(made, "nothing was stored by the failed try");
}
