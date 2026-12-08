import firebaseRulesPlugin from '@firebase/eslint-plugin-security-rules';

export default [
  {
    ignores: ['dist/**/*', 'node_modules/**/*', '.linuxvm_root/**/*'],
  },
  firebaseRulesPlugin.configs['flat/recommended'],
];
