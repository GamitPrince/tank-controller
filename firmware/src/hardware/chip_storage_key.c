#include "chip_storage_key.h"

#include <stdbool.h>
#include <string.h>

/* First: NXP's headers use its types without including it. */
#include <psa/crypto.h>

#include <fsl_device_registers.h>
#include <mcuxClEls.h>
#include <mcuxClPsaDriver_Oracle_ElsUtils.h>
#include <mcux_psa_els_pkc_common_init.h>
#include <zephyr/secure_storage/its/transform/aead.h>
#include <zephyr/sys/byteorder.h>
#include <zephyr/sys/util.h>

#define KEY_BYTES 32U
#define KEY_SLOTS 2U /* a 256-bit key takes two */
#define HMAC_BLOCK 64U
#define SHA256_END_MARK 0x80U
#define UID_BYTES sizeof(uint64_t)

BUILD_ASSERT(CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_SIZE == KEY_BYTES);

static const uint8_t label[] = TANK_CHIP_STORAGE_KEY_LABEL;
BUILD_ASSERT(sizeof(label) == MCUXCLELS_CKDF_DERIVATIONDATA_SIZE);

/*
 * The storage entry's id and owner, so that every entry has a key of its own.
 * The ELS wants the padding of SHA-256 done already, with the length of the
 * HMAC's own key block counted in.
 */
static void format_message(secure_storage_its_uid_t uid, uint8_t msg[HMAC_BLOCK])
{
	const size_t len = UID_BYTES + 1U;

	memset(msg, 0, HMAC_BLOCK);
	sys_put_le64(uid.uid, msg);
	msg[UID_BYTES] = (uint8_t)uid.caller_id;
	msg[len] = SHA256_END_MARK;
	sys_put_be16((uint16_t)((HMAC_BLOCK + len) * BITS_PER_BYTE),
		     &msg[HMAC_BLOCK - sizeof(uint16_t)]);
}

static bool hmac(mcuxClEls_KeyIndex_t slot, const uint8_t msg[HMAC_BLOCK], uint8_t key[KEY_BYTES])
{
	mcuxClEls_HmacOption_t option = {0};

	option.bits.extkey = MCUXCLELS_HMAC_EXTERNAL_KEY_DISABLE;
	MCUX_CSSL_FP_FUNCTION_CALL_BEGIN(
	    started, start_token, mcuxClEls_Hmac_Async(option, slot, NULL, msg, HMAC_BLOCK, key));
	if (start_token != MCUX_CSSL_FP_FUNCTION_CALLED(mcuxClEls_Hmac_Async) ||
	    started != MCUXCLELS_STATUS_OK_WAIT) {
		return false;
	}
	MCUX_CSSL_FP_FUNCTION_CALL_END();

	MCUX_CSSL_FP_FUNCTION_CALL_BEGIN(done, done_token,
					 mcuxClEls_WaitForOperation(MCUXCLELS_ERROR_FLAGS_CLEAR));
	if (done_token != MCUX_CSSL_FP_FUNCTION_CALLED(mcuxClEls_WaitForOperation) ||
	    done != MCUXCLELS_STATUS_OK) {
		return false;
	}
	MCUX_CSSL_FP_FUNCTION_CALL_END();
	return true;
}

/* Chip secret -> HMAC key that stays inside the ELS -> storage key. */
static psa_status_t derive(const uint8_t msg[HMAC_BLOCK], uint8_t key[KEY_BYTES])
{
	const mcuxClEls_KeyIndex_t slot = mcuxClPsaDriver_Oracle_ElsUtils_GetFreeKeySlot(KEY_SLOTS);
	mcuxClEls_KeyProp_t props = {0};
	bool ok;

	if (slot >= MCUXCLELS_KEY_SLOTS) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	props.word.value = MCUXCLELS_KEYPROPERTY_VALUE_KEY_SIZE_256 |
			   MCUXCLELS_KEYPROPERTY_VALUE_HMAC |
			   MCUXCLELS_KEYPROPERTY_VALUE_PRIVILEGED;
	if (mcuxClPsaDriver_Oracle_ElsUtils_Ckdf(TANK_CHIP_SECRET_SLOT, slot, props, label) !=
	    PSA_SUCCESS) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	ok = hmac(slot, msg, key);
	/* Also after a failure, or the slots run out. */
	if (mcuxClPsaDriver_Oracle_ElsUtils_KeyDelete(slot) != PSA_SUCCESS) {
		ok = false;
	}
	return ok ? PSA_SUCCESS : PSA_ERROR_HARDWARE_FAILURE;
}

/*
 * Called by Zephyr's secure storage, which wipes the key after use. The lock
 * is the crypto driver's own. In Zephyr 4.5.0 it does nothing, so only one
 * thread at a time may use PSA crypto or TLS: two that interrupt each other
 * crash the board, with or without this file.
 */
psa_status_t secure_storage_its_transform_aead_get_key(
    secure_storage_its_uid_t uid,
    uint8_t key[static CONFIG_SECURE_STORAGE_ITS_TRANSFORM_AEAD_KEY_SIZE])
{
	uint8_t msg[HMAC_BLOCK];
	uint32_t kdf_mask;
	psa_status_t status;

	format_message(uid, msg);
	if (mcux_els_mutex_lock() != PSA_SUCCESS) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	kdf_mask = SYSCON0->ELS_KDF_MASK;
	SYSCON0->ELS_KDF_MASK = TANK_CHIP_STORAGE_KEY_KDF_MASK;
	status = derive(msg, key);
	SYSCON0->ELS_KDF_MASK = kdf_mask;
	if (mcux_els_mutex_unlock() != PSA_SUCCESS) {
		return PSA_ERROR_HARDWARE_FAILURE;
	}
	return status;
}
