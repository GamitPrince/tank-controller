/*
 * The part of NXP's security library (ELS) that chip_storage_key.c uses, with
 * NXP's names, in front of a simulated security block (S-174). NXP's own
 * headers are for the chip only.
 */

#ifndef TANK_TESTS_FAKE_ELS_H_
#define TANK_TESTS_FAKE_ELS_H_

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include <psa/crypto.h>

#define MCUXCLELS_KEY_SLOTS 20U
#define MCUXCLELS_CKDF_DERIVATIONDATA_SIZE 12U
#define MCUXCLELS_KEYPROPERTY_VALUE_KEY_SIZE_256 (1U << 0)
#define MCUXCLELS_KEYPROPERTY_VALUE_HMAC (1U << 21)
#define MCUXCLELS_KEYPROPERTY_VALUE_PRIVILEGED (1U << 30)
#define MCUXCLELS_HMAC_EXTERNAL_KEY_DISABLE 0U
#define MCUXCLELS_ERROR_FLAGS_CLEAR 1U
#define MCUXCLELS_STATUS_OK 0x05552E03U
#define MCUXCLELS_STATUS_OK_WAIT 0x05552E07U
#define FAKE_ELS_STATUS_FAULT 0x05555338U

typedef uint32_t mcuxClEls_KeyIndex_t;
typedef uint32_t mcuxClEls_Status_t;
typedef union {
	struct {
		uint32_t value;
	} word;
} mcuxClEls_KeyProp_t;
typedef union {
	struct {
		uint32_t extkey : 1;
	} bits;
} mcuxClEls_HmacOption_t;

/* NXP's check that a function really ran: each one leaves a token of its own. */
#define FAKE_ELS_TOKEN_mcuxClEls_Hmac_Async 0x5AU
#define FAKE_ELS_TOKEN_mcuxClEls_WaitForOperation 0xA5U
#define MCUX_CSSL_FP_FUNCTION_CALLED(function) FAKE_ELS_TOKEN_##function
#define MCUX_CSSL_FP_FUNCTION_CALL_BEGIN(result, seen, call)                                       \
	do {                                                                                       \
		const mcuxClEls_Status_t result = (call);                                          \
	const uint32_t seen = fake_els.fp_token
#define MCUX_CSSL_FP_FUNCTION_CALL_END()                                                           \
	}                                                                                          \
	while (false)

struct fake_syscon {
	uint32_t ELS_KDF_MASK;
};

struct fake_els_slot {
	bool used;
	uint8_t key[32];
};

struct fake_els {
	/* The chip. */
	uint8_t secret[32];
	uint32_t state_counter;
	struct fake_syscon syscon;
	struct fake_els_slot slots[MCUXCLELS_KEY_SLOTS];
	/* What the caller did. */
	int lock_depth;
	unsigned int derivations;
	unsigned int unlocked_uses;
	uint32_t source_slot;
	uint32_t props;
	uint8_t label[MCUXCLELS_CKDF_DERIVATIONDATA_SIZE];
	uint8_t message[64];
	/* What shall fail. */
	bool fail_lock;
	bool fail_unlock;
	bool fail_ckdf;
	bool fail_hmac_start;
	bool fail_hmac_end;
	bool fail_delete;
	bool skip_hmac_start;
	bool skip_hmac_end;
	uint32_t fp_token;
};

extern struct fake_els fake_els;
#define SYSCON0 (&fake_els.syscon)

/* A chip that has just started. Every chip number has another secret. */
void fake_els_reset(uint8_t chip);
unsigned int fake_els_used_slots(void);

int mcux_els_mutex_lock(void);
int mcux_els_mutex_unlock(void);
mcuxClEls_KeyIndex_t mcuxClPsaDriver_Oracle_ElsUtils_GetFreeKeySlot(uint32_t needed);
psa_status_t mcuxClPsaDriver_Oracle_ElsUtils_Ckdf(mcuxClEls_KeyIndex_t from,
						  mcuxClEls_KeyIndex_t to,
						  mcuxClEls_KeyProp_t props, const uint8_t *label);
psa_status_t mcuxClPsaDriver_Oracle_ElsUtils_KeyDelete(mcuxClEls_KeyIndex_t slot);
mcuxClEls_Status_t mcuxClEls_Hmac_Async(mcuxClEls_HmacOption_t option, mcuxClEls_KeyIndex_t slot,
					const uint8_t *padded_key, const uint8_t *input, size_t len,
					uint8_t *output);
mcuxClEls_Status_t mcuxClEls_WaitForOperation(uint32_t flags);

#endif /* TANK_TESTS_FAKE_ELS_H_ */
