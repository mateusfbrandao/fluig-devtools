// js/dump-sanitize.js — Mascara de dados sensiveis do dump
// Script classico (escopo global compartilhado); ordem de carga definida em panel.html.

// ---------------------------------------------------------------------------
// Mascara de dados sensiveis
// ---------------------------------------------------------------------------
//
// Aplicada sobre o dump FINAL (campos, tabelas, logs, contexto e rede) quando a
// opcao "Mascarar dados sensiveis" esta marcada (padrao: ligada). Dois eixos:
//   1. Pelo NOME da chave/campo: senha, token, secret, authorization... o valor
//      inteiro vira "***", seja qual for o conteudo.
//   2. Pelo CONTEUDO da string: CPF/CNPJ formatados, e-mail, "Bearer xxx" e
//      parametros sensiveis de query string.
// CPF/CNPJ SEM pontuacao so sao mascarados quando o valor inteiro e so digitos
// (11 ou 14), para nao mascarar ids numericos dentro de textos maiores.

var MASK_TEXT = '***';
var MASK_SHORT_TOKENS = ['rg', 'auth', 'chave', 'cvv', 'jwt', 'pwd', 'pass', 'cep', 'mail'];
var MASK_COMPOUND_TOKENS = ['api key', 'consumer key', 'consumer secret', 'auth token', 'conta bancaria', 'e mail'];
var MASK_SAFE_TERMS = [
  'senha', 'password', 'passwd', 'passphrase', 'token', 'secret', 'authorization',
  'cookie', 'apikey', 'csrf', 'credential', 'cpf', 'cnpj',
  'salario', 'remuneracao', 'cartao', 'bearer', 'session',
  'telefone', 'celular', 'matricula', 'credito', 'agencia', 'email', 'contabancaria'
];
var MASK_QUERY_RE = /([?&](?:[^=&#]*(?:senha|password|passwd|pwd|token|secret|authorization|cookie|api[-_]?key|csrf|credential)[^=&#]*)=)[^&#]*/gi;
var MASK_CPF_RE = /\b\d{3}\.\d{3}\.\d{3}-\d{2}\b/g;
var MASK_CNPJ_RE = /\b\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}\b/g;
var MASK_EMAIL_RE = /\b([A-Za-z0-9._%+\-])[A-Za-z0-9._%+\-]*@([A-Za-z0-9.\-]+\.[A-Za-z]{2,})\b/g;
var MASK_BEARER_RE = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=\-]{8,}/gi;
var MASK_JWT_RE = /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}(?![A-Za-z0-9_-])/g;
var MASK_JSON_KV_RE = /"((?:[^"\\]|\\.)*)"\s*:\s*("(?:[^"\\]|\\.)*"|"[^"\n]*(?=\u2026\s*\[\+\d+\s*chars\])|\d{4,})/g;
var MASK_LOG_KV_RE = /\b([A-Za-z0-9_.\-]+)\s*=\s*([^\s&;,}"']+)/g;

function normalizeKeyText(key) {
  var s = String(key == null ? '' : key);
  if (typeof s.normalize === 'function') {
    s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }
  return s;
}

function keyTokens(key) {
  var norm = normalizeKeyText(key);
  var split = norm
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2')
    .toLowerCase();
  return split.split(/[^a-z0-9]+/).filter(Boolean);
}

function isSensitiveKey(key) {
  if (!key) { return false; }
  var normLower = normalizeKeyText(key).toLowerCase();
  var tokens = keyTokens(key);
  var i;

  for (i = 0; i < tokens.length; i++) {
    if (MASK_SHORT_TOKENS.indexOf(tokens[i]) >= 0) { return true; }
  }
  for (i = 0; i < tokens.length - 1; i++) {
    if (MASK_COMPOUND_TOKENS.indexOf(tokens[i] + ' ' + tokens[i + 1]) >= 0) { return true; }
  }
  for (i = 0; i < MASK_SAFE_TERMS.length; i++) {
    var term = MASK_SAFE_TERMS[i];
    if (tokens.indexOf(term) >= 0 || normLower.indexOf(term) >= 0) { return true; }
  }
  return false;
}

// Contador de itens mascarados na execucao corrente (zerado por maskDump).
var maskCount = 0;

function maskString(s) {
  if (typeof s !== 'string' || !s) { return s; }
  var trimmed = s.replace(/^\s+|\s+$/g, '');
  if ((trimmed.charAt(0) === '{' && trimmed.charAt(trimmed.length - 1) === '}') ||
      (trimmed.charAt(0) === '[' && trimmed.charAt(trimmed.length - 1) === ']')) {
    try {
      var parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object') {
        var beforeCount = maskCount;
        var maskedObj = maskDeep(parsed, null);
        if (maskCount > beforeCount) {
          return JSON.stringify(maskedObj);
        }
        return s;
      }
    } catch (e) { /* JSON truncado ou invalido: segue para regexes */ }
  }

  var out = s;
  var changed = false;

  var next = out.replace(MASK_JSON_KV_RE, function (full, key, val) {
    if (!isSensitiveKey(key)) { return full; }
    if (val === '""' || val === '"' + MASK_TEXT + '"') { return full; }
    changed = true;
    return full.slice(0, full.length - val.length) + '"' + MASK_TEXT + '"';
  });
  out = next;

  next = out.replace(MASK_QUERY_RE, '$1' + MASK_TEXT);
  if (next !== out) { changed = true; out = next; }

  next = out.replace(MASK_BEARER_RE, '$1 ' + MASK_TEXT);
  if (next !== out) { changed = true; out = next; }

  next = out.replace(MASK_LOG_KV_RE, function (full, key, val) {
    if (val === MASK_TEXT || !isSensitiveKey(key)) { return full; }
    changed = true;
    return full.slice(0, full.length - val.length) + MASK_TEXT;
  });
  out = next;

  next = out.replace(MASK_JWT_RE, MASK_TEXT);
  if (next !== out) { changed = true; out = next; }

  next = out.replace(MASK_CNPJ_RE, MASK_TEXT);
  if (next !== out) { changed = true; out = next; }

  next = out.replace(MASK_CPF_RE, MASK_TEXT);
  if (next !== out) { changed = true; out = next; }

  next = out.replace(MASK_EMAIL_RE, '$1' + MASK_TEXT + '@$2');
  if (next !== out) { changed = true; out = next; }

  if (/^\d{11}$/.test(out) || /^\d{14}$/.test(out)) {
    out = MASK_TEXT;
    changed = true;
  }

  if (changed) { maskCount++; }
  return out;
}

// Percorre qualquer estrutura JSON. `key` e o nome da chave pai (nome do campo,
// no caso de fields/tables): se for sensivel, o valor inteiro e mascarado.
function maskDeep(value, key) {
  if (value == null) { return value; }
  if (key && isSensitiveKey(key) && (typeof value !== 'object')) {
    if (value === '' ) { return value; }
    maskCount++;
    return MASK_TEXT;
  }
  if (typeof value === 'string') { return maskString(value); }
  if (Array.isArray(value)) {
    return value.map(function (v) { return maskDeep(v, key); });
  }
  if (typeof value === 'object') {
    var res = {};
    Object.keys(value).forEach(function (k) { setOwn(res, k, maskDeep(value[k], k)); });
    return res;
  }
  return value;
}

// Devolve uma copia mascarada do dump e registra a quantidade em meta.masked.
function maskDump(out) {
  maskCount = 0;
  var masked = maskDeep(out, null);
  if (masked && masked.meta) { masked.meta.masked = maskCount; }
  return masked;
}
