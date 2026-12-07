'use strict';

// NEAR AI Cloud is a model endpoint. It is not the suit and not the till.
// The key stays in the environment. This module does not send a request.

const CLOUD_COMPLETIONS = 'https://cloud-api.near.ai/v1/chat/completions';
const ATTESTATION_REPORT = 'https://cloud-api.near.ai/v1/attestation/report';

function nearModelDecision(input, env) {
  const source = env || process.env;
  const visibility = input && input.visibility;
  if (visibility !== 'private') {
    return { allow: false, reason: 'a public job does not call NEAR AI Cloud' };
  }
  const key = source.NEAR_AI_API_KEY;
  if (typeof key !== 'string' || key.length === 0) {
    return { allow: false, reason: 'NEAR_AI_API_KEY is not on this mill' };
  }
  if (input.claimEnclave === true && input.attestationChecked !== true) {
    return { allow: false, reason: 'an enclave claim needs the attestation report checked first' };
  }
  return {
    allow: true,
    endpoint: CLOUD_COMPLETIONS,
    attestation: ATTESTATION_REPORT,
  };
}

module.exports = { nearModelDecision, CLOUD_COMPLETIONS, ATTESTATION_REPORT };
