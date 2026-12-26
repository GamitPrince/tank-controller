/*
 * A simulated security block (S-174). It mixes the same things into a derived
 * key as the real one was measured to do: the secret, the label, the
 * properties, the mask register and, unless masked, the chip's state counter.
 */

#include "fake_els.h"

#include <string.h>

#include <zephyr/sys/util.h>
#include <zephyr/ztest.h>

#define FIRST_FREE_SLOT 5U /* the boot ROM's own keys are below it */
#define KEY_SLOTS 2U

struct fake_els fake_els;

void fake_els_reset(uint8_t chip)
{
	memset(&fake_els, 0, sizeof(fake_els));
	memset(fake_els.secret, chip, sizeof(fake_els.secret));
	fake_els.state_counter = 4U;
	for (unsigned int i = 0U; i < FIRST_FREE_SLOT; i++) {
		fake_els.slots[i].used = true;
	}
}

unsigned int fake_els_used_slots(void)
{
	unsigned int used = 0U;

	ARRAY_FOR_EACH(fake_els.slots, i)
	{
		used += fake_els.slots[i].used ? 1U : 0U;
	}
	return used - FIRST_FREE_SLOT;
}

static void note_use(void)
{
	if (fake_els.lock_depth != 1) {
		fake_els.unlocked_uses++;
	}
}

static void hash(const void *data, size_t size, uint8_t out[32])
{
	size_t len;

	zassert_equal(psa_hash_compute(PSA_ALG_SHA_256, data, size, out, 32U, &len), PSA_SUCCESS);
}

int mcux_els_mutex_lock(void)
{
	if (fake_els.fail_lock) {
		return PSA_ERROR_GENERIC_ERROR;
	}
	fake_els.lock_depth++;
	return PSA_SUCCESS;
}

int mcux_els_mutex_unlock(void)
{
	fake_els.lock_depth--;
	return fake_els.fail_unlock ? PSA_ERROR_GENERIC_ERROR : PSA_SUCCESS;
}

mcuxClEls_KeyIndex_t mcuxClPsaDriver_Oracle_ElsUtils_GetFreeKeySlot(uint32_t needed)
{
	note_use();
	zassert_equal(needed, KEY_SLOTS);
	for (uint32_t i = 0U; i + 1U < MCUXCLELS_KEY_SLOTS; i++) {
		if (!fake_els.slots[i].used && !fake_els.slots[i + 1U].used) {
			return i;
		}
	}
	return MCUXCLELS_KEY_SLOTS;
}

psa_status_t mcuxClPsaDriver_Oracle_ElsUtils_Ckdf(mcuxClEls_KeyIndex_t from,
						  mcuxClEls_KeyIndex_t to,
						  mcuxClEls_KeyProp_t props, const uint8_t *label)
{
	struct {
		uint8_t secret[32];
		uint8_t label[MCUXCLELS_CKDF_DERIVATIONDATA_SIZE];
		uint32_t props;
		uint32_t mask;
		uint32_t state;
	} in = {.props = props.word.value,
		.mask = fake_els.syscon.ELS_KDF_MASK,
		.state = fake_els.state_counter & ~fake_els.syscon.ELS_KDF_MASK};

	note_use();
	zassert_false(fake_els.slots[to].used || fake_els.slots[to + 1U].used);
	fake_els.derivations++;
	fake_els.source_slot = from;
	fake_els.props = props.word.value;
	memcpy(fake_els.label, label, sizeof(fake_els.label));
	if (fake_els.fail_ckdf) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	memcpy(in.secret, fake_els.secret, sizeof(in.secret));
	memcpy(in.label, label, sizeof(in.label));
	hash(&in, sizeof(in), fake_els.slots[to].key);
	fake_els.slots[to].used = true;
	fake_els.slots[to + 1U].used = true;
	return PSA_SUCCESS;
}

psa_status_t mcuxClPsaDriver_Oracle_ElsUtils_KeyDelete(mcuxClEls_KeyIndex_t slot)
{
	note_use();
	if (fake_els.fail_delete) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	fake_els.slots[slot].used = false;
	fake_els.slots[slot + 1U].used = false;
	return PSA_SUCCESS;
}

mcuxClEls_Status_t mcuxClEls_Hmac_Async(mcuxClEls_HmacOption_t option, mcuxClEls_KeyIndex_t slot,
					const uint8_t *padded_key, const uint8_t *input, size_t len,
					uint8_t *output)
{
	uint8_t in[sizeof(fake_els.slots[0].key) + sizeof(fake_els.message)];

	note_use();
	zassert_equal(option.bits.extkey, MCUXCLELS_HMAC_EXTERNAL_KEY_DISABLE);
	zassert_is_null(padded_key);
	zassert_equal(len, sizeof(fake_els.message));
	zassert_true(fake_els.slots[slot].used);
	fake_els.fp_token =
	    fake_els.skip_hmac_start ? 0U : MCUX_CSSL_FP_FUNCTION_CALLED(mcuxClEls_Hmac_Async);
	if (fake_els.fail_hmac_start) {
		return FAKE_ELS_STATUS_FAULT;
	}
	memcpy(fake_els.message, input, len);
	memcpy(in, fake_els.slots[slot].key, sizeof(fake_els.slots[slot].key));
	memcpy(&in[sizeof(fake_els.slots[slot].key)], input, len);
	hash(in, sizeof(in), output);
	return MCUXCLELS_STATUS_OK_WAIT;
}

mcuxClEls_Status_t mcuxClEls_WaitForOperation(uint32_t flags)
{
	note_use();
	zassert_equal(flags, MCUXCLELS_ERROR_FLAGS_CLEAR);
	fake_els.fp_token =
	    fake_els.skip_hmac_end ? 0U : MCUX_CSSL_FP_FUNCTION_CALLED(mcuxClEls_WaitForOperation);
	return fake_els.fail_hmac_end ? FAKE_ELS_STATUS_FAULT : MCUXCLELS_STATUS_OK;
}
