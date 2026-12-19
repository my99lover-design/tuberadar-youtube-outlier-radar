/* TubeRadar — lib/ai.js
 * BYOK provider adapters: OpenAI / Anthropic Claude / Google Gemini.
 * Builds a fetch request description and extracts the text reply.
 * The API key never leaves the user's browser except to the provider itself.
 */
(function (root) {
  'use strict';
  var TubeRadar = (root.TubeRadar = root.TubeRadar || {});

  var PROVIDERS = {
    openai: { label: 'OpenAI', defaultModel: 'gpt-4o-mini', keyUrl: 'https://platform.openai.com/api-keys' },
    anthropic: { label: 'Anthropic Claude', defaultModel: 'claude-3-5-haiku-latest', keyUrl: 'https://console.anthropic.com/settings/keys' },
    gemini: { label: 'Google Gemini', defaultModel: 'gemini-2.0-flash', keyUrl: 'https://aistudio.google.com/app/apikey' }
  };

  function normalizeProvider(provider) {
    var p = String(provider || '').toLowerCase();
    if (p === 'claude' || p === 'anthropic') return 'anthropic';
    if (p === 'gemini' || p === 'google') return 'gemini';
    return 'openai';
  }

  function normalizeModel(provider, model) {
    var p = normalizeProvider(provider);
    var m = String(model || '').trim();
    return m || PROVIDERS[p].defaultModel;
  }

  function buildRequest(opts) {
    var o = opts || {};
    var provider = normalizeProvider(o.provider);
    var model = normalizeModel(provider, o.model);
    var apiKey = String(o.apiKey || '').trim();
    var system = String(o.system || '');
    var user = String(o.user || '');
    var maxTokens = o.maxTokens || 2400;

    if (provider === 'anthropic') {
      return {
        provider: provider,
        url: 'https://api.anthropic.com/v1/messages',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-api-key': apiKey,
          'anthropic-version': '2023-06-01',
          'anthropic-dangerous-direct-browser-access': 'true'
        },
        body: {
          model: model,
          max_tokens: maxTokens,
          system: system,
          messages: [{ role: 'user', content: user }]
        }
      };
    }

    if (provider === 'gemini') {
      return {
        provider: provider,
        url: 'https://generativelanguage.googleapis.com/v1beta/models/' + encodeURIComponent(model) + ':generateContent',
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-goog-api-key': apiKey
        },
        body: {
          systemInstruction: { parts: [{ text: system }] },
          contents: [{ role: 'user', parts: [{ text: user }] }],
          generationConfig: { temperature: 0.7, maxOutputTokens: maxTokens, responseMimeType: 'application/json' }
        }
      };
    }

    return {
      provider: 'openai',
      url: 'https://api.openai.com/v1/chat/completions',
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'authorization': 'Bearer ' + apiKey
      },
      body: {
        model: model,
        temperature: 0.7,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: user }
        ]
      }
    };
  }

  function extractText(provider, json) {
    var p = normalizeProvider(provider);
    var data = json || {};
    if (p === 'anthropic') {
      var blocks = Array.isArray(data.content) ? data.content : [];
      var parts = [];
      for (var i = 0; i < blocks.length; i++) {
        if (blocks[i] && typeof blocks[i].text === 'string') parts.push(blocks[i].text);
      }
      return parts.join('\n').trim();
    }
    if (p === 'gemini') {
      var cands = data.candidates || [];
      var first = cands[0] || {};
      var content = first.content || {};
      var gparts = content.parts || [];
      var out = [];
      for (var j = 0; j < gparts.length; j++) {
        if (gparts[j] && typeof gparts[j].text === 'string') out.push(gparts[j].text);
      }
      return out.join('\n').trim();
    }
    var choices = data.choices || [];
    var msg = (choices[0] && choices[0].message) || {};
    return typeof msg.content === 'string' ? msg.content.trim() : '';
  }

  function extractError(json, status) {
    var data = json || {};
    if (data.error) {
      if (typeof data.error === 'string') return data.error;
      if (typeof data.error.message === 'string') return data.error.message;
    }
    if (typeof data.message === 'string') return data.message;
    return 'Request failed (HTTP ' + status + ')';
  }

  TubeRadar.ai = {
    PROVIDERS: PROVIDERS,
    normalizeProvider: normalizeProvider,
    normalizeModel: normalizeModel,
    buildRequest: buildRequest,
    extractText: extractText,
    extractError: extractError
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
