/**
 * "No network" rules for published library code (spec §4.1 and §14).
 *
 * The library must never open a network connection: no `fetch`, XHR,
 * WebSocket, beacon, remote import or Node networking module. The few places
 * that legitimately load a user-provided WASM URL must opt out explicitly with
 * an `eslint-disable-next-line` comment that states the reason, so every
 * exception shows up in review.
 */

const NETWORK_GLOBALS = [
  'fetch',
  'XMLHttpRequest',
  'WebSocket',
  'WebSocketStream',
  'WebTransport',
  'EventSource',
  'RTCPeerConnection',
  'importScripts',
];

const GLOBAL_OBJECTS = ['globalThis', 'window', 'self', 'global'];

const NODE_NETWORK_MODULES = ['http', 'https', 'http2', 'net', 'tls', 'dgram', 'dns'];

const NETWORK_PACKAGES = [
  'undici',
  'node-fetch',
  'cross-fetch',
  'isomorphic-fetch',
  'axios',
  'got',
  'ky',
  'ws',
  'socket.io-client',
];

const message = 'Network access is forbidden in published packages (spec §4.1: local only).';

/** @type {import('eslint').Linter.RulesRecord} */
export const noNetworkRules = {
  'no-restricted-globals': ['error', ...NETWORK_GLOBALS.map((name) => ({ name, message }))],
  'no-restricted-properties': [
    'error',
    ...GLOBAL_OBJECTS.flatMap((object) =>
      NETWORK_GLOBALS.map((property) => ({ object, property, message })),
    ),
    { object: 'navigator', property: 'sendBeacon', message },
  ],
  'no-restricted-imports': [
    'error',
    {
      paths: [
        ...NODE_NETWORK_MODULES.flatMap((name) => [
          { name, message },
          { name: `node:${name}`, message },
        ]),
        ...NETWORK_PACKAGES.map((name) => ({ name, message })),
      ],
    },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: 'ImportExpression > Literal[value=/^(https?|wss?):/i]',
      message,
    },
    {
      selector: 'ImportDeclaration > Literal[value=/^(https?|wss?):/i]',
      message,
    },
  ],
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
};
