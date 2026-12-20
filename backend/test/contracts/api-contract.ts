export interface ApiContractCase {
  name: string;
  method: 'get' | 'post';
  path: string;
  payload?: Record<string, unknown>;
  status: number;
  kind: 'success' | 'error';
  dataRequired?: string[];
  paginated?: boolean;
  errorCode?: string;
  errorFields?: string[];
  documented?: boolean;
}

export const API_CONTRACT = {
  version: 'v1',
  openApi: '3.',
  title: 'SkillSync API',
  successEnvelope: {
    required: ['success', 'statusCode', 'message', 'data', 'timestamp', 'path', 'requestId'],
  },
  errorEnvelope: {
    required: ['success', 'statusCode', 'message', 'error', 'code', 'timestamp', 'path', 'requestId'],
  },
  cases: [
    {
      name: 'POST /auth/nonce returns a nonce payload',
      method: 'post',
      path: '/api/v1/auth/nonce',
      payload: { walletAddress: `G${'A'.repeat(55)}` },
      status: 200,
      kind: 'success',
      dataRequired: ['nonce', 'expiresIn'],
      documented: true,
    },
    {
      name: 'POST /auth/login returns validation errors for malformed input',
      method: 'post',
      path: '/api/v1/auth/login',
      payload: { walletAddress: 'not-a-wallet' },
      status: 400,
      kind: 'error',
      errorCode: 'validation_failed',
      errorFields: ['walletAddress', 'nonce', 'signature'],
      documented: true,
    },
    {
      name: 'GET /contracts/sample returns the standard success envelope',
      method: 'get',
      path: '/api/v1/contracts/sample',
      status: 200,
      kind: 'success',
      dataRequired: ['id'],
      documented: true,
    },
    {
      name: 'GET /contracts/items wraps pagination inside data',
      method: 'get',
      path: '/api/v1/contracts/items',
      status: 200,
      kind: 'success',
      paginated: true,
      documented: true,
    },
    {
      name: 'GET unknown route returns the error envelope',
      method: 'get',
      path: '/api/v1/contracts/missing',
      status: 404,
      kind: 'error',
      errorCode: 'not_found',
      documented: false,
    },
  ] as ApiContractCase[],
};
