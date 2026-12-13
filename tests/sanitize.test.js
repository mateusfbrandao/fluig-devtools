'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const { createExtensionContext } = require('./helpers');

function loadSanitizeCtx() {
  return createExtensionContext(['js/bridge.js', 'js/dump-sanitize.js']);
}

describe('dump-sanitize.js (maskDump, maskString, maskDeep)', () => {
  it('mascara JSON serializado em string quando ha campos ou valores sensiveis', () => {
    const ctx = loadSanitizeCtx();
    ctx.maskCount = 0;

    const sensitiveJson = JSON.stringify({
      usuario: 'ana',
      token: 'abc-123456',
      cpf: '123.456.789-00'
    });
    const masked = ctx.maskString(sensitiveJson);
    const parsed = JSON.parse(masked);

    assert.equal(parsed.usuario, 'ana');
    assert.equal(parsed.token, '***');
    assert.equal(parsed.cpf, '***');
    assert.equal(ctx.maskCount, 2);

    const safeJson = '{"usuario":"ana","status":"ativo"}';
    assert.equal(ctx.maskString(safeJson), safeJson);
    assert.equal(ctx.maskCount, 2);
  });

  it('mascara valores em JSON truncado com sufixo "… [+N chars]"', () => {
    const ctx = loadSanitizeCtx();
    ctx.maskCount = 0;

    const truncatedStr = '{"usuario":"joao","token":"secreto-muito-longo… [+42 chars]';
    const out = ctx.maskString(truncatedStr);
    assert.equal(out, '{"usuario":"joao","token":"***"… [+42 chars]');
    assert.equal(ctx.maskCount, 1);

    const truncatedNum = '{"cpf":12345678901,"obs":"texto… [+15 chars]';
    const outNum = ctx.maskString(truncatedNum);
    assert.equal(outNum, '{"cpf":"***","obs":"texto… [+15 chars]');
    assert.equal(ctx.maskCount, 2);
  });

  it('mascara Bearer/Basic de forma case-insensitive', () => {
    const ctx = loadSanitizeCtx();

    assert.equal(
      ctx.maskString('Header: bearer AbCdEf123456'),
      'Header: bearer ***'
    );
    assert.equal(
      ctx.maskString('Header: BEARER XYZ_987654321'),
      'Header: BEARER ***'
    );
    assert.equal(
      ctx.maskString('Auth: basic dXNlcjpzZW5oYQ=='),
      'Auth: basic ***'
    );
    assert.equal(ctx.maskString('bearer curto'), 'bearer curto');
  });

  it('mascara tokens JWT eyJ...', () => {
    const ctx = loadSanitizeCtx();
    const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dozjgNryP4J3jVmNHl0w5N_XgL0n3I9PlFUP0THsR8U';
    assert.equal(ctx.maskString('JWT=' + jwt + ' ok'), 'JWT=*** ok');
  });

  it('mascara parametros sensiveis em query strings como authorization e cookie', () => {
    const ctx = loadSanitizeCtx();
    const url = 'https://fluig.exemplo/api/v1/items?page=2&authorization=BearerSecret123&cookie=JSESSIONID=xyz999&limit=10';
    assert.equal(
      ctx.maskString(url),
      'https://fluig.exemplo/api/v1/items?page=2&authorization=***&cookie=***&limit=10'
    );
  });

  it('mascara chaves sensiveis PT-BR e Fluig (com acentos, camelCase e snake_case)', () => {
    const ctx = loadSanitizeCtx();
    const input = {
      cpfSolicitante: '11122233344',
      rgUsuario: '1234567',
      senhaAcesso: 'minhaSenha',
      salarioBruto: 8500,
      'remuneração': '9000',
      contaBancaria: '12345-6',
      chaveAcesso: 'k-999',
      matricula: '00421',
      telefoneContato: '11999990000',
      celular: '11988887777',
      cepEntrega: '01310-100',
      eMail: 'maria@empresa.com.br',
      apiKey: 'secret-key',
      consumerSecret: 'cs-123',
      cvv: '999',
      cartaoCredito: '4111111111111111',
      vazio: ''
    };
    ctx.maskCount = 0;
    const masked = ctx.maskDeep(input, null);

    for (const k of Object.keys(input)) {
      if (k === 'vazio') {
        assert.equal(masked[k], '');
      } else {
        assert.equal(masked[k], '***', `Esperava chave sensivel "${k}" mascarada`);
      }
    }

    // Sem chave sensivel, e-mail, CPF/CNPJ e digitos puros continuam mascarados pelo conteudo
    assert.equal(ctx.maskDeep('joao.silva@fluig.com.br', 'contato'), 'j***@fluig.com.br');
    assert.equal(ctx.maskDeep('12.345.678/0001-99', 'documento'), '***');
    assert.equal(ctx.maskDeep('12345678901', 'numero'), '***');
  });

  it('nao gera falsos positivos para className, bypass, target, merge ou textos comuns', () => {
    const ctx = loadSanitizeCtx();
    ctx.maskCount = 0;

    const clean = {
      className: 'btn-primary',
      bypass: true,
      target: '_blank',
      merge: 'fast-forward',
      margem: '10px',
      carga: 42,
      codigoPedido: '1234567890' // 10 digitos (nao e CPF 11 nem CNPJ 14)
    };

    const res = ctx.maskDeep(clean, null);
    assert.deepEqual(JSON.parse(JSON.stringify(res)), clean);
    assert.equal(ctx.maskCount, 0);
  });

  it('protege contra chaves __proto__ e constructor sem poluir Object.prototype', () => {
    const ctx = loadSanitizeCtx();
    const vmObjectProto = vm.runInContext('Object.prototype', ctx);

    const maliciousObj = JSON.parse(
      '{"__proto__":{"polluted":"fromObj"},"constructor":{"prototype":{"polluted2":"fromCtor"}},"cpf":"123.456.789-00","ok":"sim"}'
    );

    const res = ctx.maskDeep(maliciousObj, null);

    assert.equal(({}).polluted, undefined);
    assert.equal(({}).polluted2, undefined);
    assert.equal(vmObjectProto.polluted, undefined);
    assert.equal(vmObjectProto.polluted2, undefined);
    assert.equal(Object.prototype.hasOwnProperty.call(res, '__proto__'), true);
    assert.equal(Object.getPrototypeOf(res), vmObjectProto);
    assert.equal(res.cpf, '***');
    assert.equal(res.ok, 'sim');

    // Tambem via JSON em string
    const jsonWithProto = '{"__proto__":{"pollutedStr":"yes"},"token":"secret-val"}';
    const maskedJsonStr = ctx.maskString(jsonWithProto);
    assert.equal(({}).pollutedStr, undefined);
    assert.equal(vmObjectProto.pollutedStr, undefined);
    const parsedBack = JSON.parse(maskedJsonStr);
    assert.equal(parsedBack.token, '***');
  });

  it('maskDump zera maskCount, mascara todo o dump e grava meta.masked === maskCount', () => {
    const ctx = loadSanitizeCtx();
    ctx.maskCount = 999;

    const dump = {
      meta: { fieldCount: 2 },
      fields: {
        nome: 'Carlos',
        senha: '123',
        emailContato: 'carlos@dominio.com'
      },
      tables: {
        itens: [
          { descricao: 'Item A', cpf: '123.456.789-00' }
        ]
      },
      logs: [
        { level: 'info', msg: 'Auth: Bearer mySecretToken1234' }
      ],
      network: {
        rest: [
          { url: 'https://fluig.local/api?token=abc&ok=1' }
        ]
      }
    };

    const masked = ctx.maskDump(dump);

    assert.equal(masked.fields.nome, 'Carlos');
    assert.equal(masked.fields.senha, '***');
    assert.equal(masked.fields.emailContato, '***');
    assert.equal(masked.tables.itens[0].cpf, '***');
    assert.equal(masked.logs[0].msg, 'Auth: Bearer ***');
    assert.equal(masked.network.rest[0].url, 'https://fluig.local/api?token=***&ok=1');

    // 5 itens mascarados: senha, emailContato, cpf, log msg, rest url
    assert.equal(ctx.maskCount, 5);
    assert.equal(masked.meta.masked, ctx.maskCount);
    // Original preservado
    assert.equal(dump.fields.senha, '123');
    assert.equal(dump.meta.masked, undefined);
  });
});
