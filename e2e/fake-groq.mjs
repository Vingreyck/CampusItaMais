// Groq de mentira para os testes de navegador: responde como a API real, sem internet e sem gastar limite.
import http from 'node:http';

const PORT = Number(process.env.FAKE_GROQ_PORT || 3211);
const calls = [];

const json = (res, body, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
};

/** Ata de reunião gravada: usa a pauta (S1, ITA-n) e a data que vêm no pedido, como a IA real faria. */
function ata(user) {
  const date = /em (\d{2})\/(\d{2})\/(\d{4})/.exec(user);
  const next = date ? new Date(Date.UTC(+date[3], +date[2] - 1, +date[1] + 7)).toISOString().slice(0, 10) : null;
  const pauta = user.split('AÇÕES ABERTAS')[0];
  const code = /ITA-(\d+)/.exec(pauta);
  const adhoc = /Reunião com Reunião gravada/.test(user);
  return {
    com_quem: adhoc ? 'Reitoria' : null,
    resumo: adhoc ? 'A Reitoria confirmou a verba da obra para março.' : 'A SECI entrega o levantamento das salas até sexta.',
    decisoes: adhoc ? ['Verba da obra confirmada para março'] : ['SECI faz o levantamento das salas'],
    encaminhamentos: [{ o_que: 'Levantar as salas disponíveis', quem: 'SECI', prazo: null }],
    concluir: /S1:/.test(user) ? ['S1'] : [],
    novas_etapas: code ? [{ codigo: Number(code[1]), titulo: 'Levantar as salas disponíveis', quem: 'SECI', prazo: null }] : [],
    agenda: next && !adhoc ? [{ data: next, hora: '09:00', com_quem: 'SECI', assunto: 'retorno do levantamento' }] : [],
    pessoal: adhoc ? [] : ['Ligar para a PROAD sobre as salas'],
    acoes_citadas: code ? [Number(code[1])] : [],
  };
}

function answer(userMessage) {
  const itens = [];
  if (/Quiosque/i.test(userMessage)) {
    itens.push({ acao: 'criar', codigo: null, titulo: 'Quiosque de informações (IA)', descricao: 'Totem na entrada.', categoria: 'Infraestrutura', status: 'Fazendo', prioridade: 'Alta', subtarefas: ['Escolher o local', 'Comprar o totem'], motivo: 'citado na ata' });
  }
  const mini = /ITA-(\d+) \| \w+ \| Buscar melhorias do mini-auditório/.exec(userMessage);
  if (/mini-?audit/i.test(userMessage) && mini) {
    itens.push({ acao: 'atualizar', codigo: Number(mini[1]), titulo: 'Buscar melhorias do mini-auditório', status: 'Em análise', prioridade: 'Altíssima', subtarefas: ['Visita técnica'], motivo: 'item 2 da ata' });
  }
  if (/Horta comunit/i.test(userMessage)) {
    itens.push({ acao: 'criar', titulo: 'Horta comunitária (arquivo)', status: null, subtarefas: ['Definir o terreno'] });
  }
  return { itens };
}

http
  .createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      const path = req.url.split('?')[0];
      if (path === '/health') return json(res, { ok: true });
      if (path === '/__calls') return json(res, calls);
      if (path === '/openai/v1/models') return json(res, { data: [{ id: 'openai/gpt-oss-120b', active: true }, { id: 'whisper-large-v3-turbo', active: true }] });
      if (path === '/openai/v1/chat/completions') {
        const payload = JSON.parse(body.toString());
        calls.push({ path, user: payload.messages[1].content, auth: req.headers.authorization });
        const system = payload.messages[0].content;
        const out = system.includes('ATA_DA_REUNIAO') ? ata(payload.messages[1].content) : system.includes('PONTOS_DA_PARTE') ? { pontos: ['Ponto relevante.'] } : answer(payload.messages[1].content);
        return json(res, { choices: [{ message: { content: JSON.stringify(out) } }] });
      }
      if (path === '/openai/v1/audio/transcriptions') {
        const raw = body.toString('latin1');
        const verbose = raw.includes('verbose_json');
        const prompt = /name="prompt"\r\n\r\n([^\r]*)/.exec(raw)?.[1] ?? '';
        calls.push({ path, bytes: body.length, auth: req.headers.authorization, verbose, prompt: Buffer.from(prompt, 'latin1').toString('utf8') });
        if (verbose)
          return json(res, {
            text: '',
            segments: [
              { text: 'Bom dia a todos.', no_speech_prob: 0.1 },
              { text: 'A SECI vai entregar o levantamento das salas até sexta.', no_speech_prob: 0.05 },
              { text: 'Legendas pela comunidade Amara.org', no_speech_prob: 0.3 },
            ],
          });
        return json(res, { text: 'Horta comunitária: criar a ação na reunião de hoje.' });
      }
      json(res, { error: { message: 'rota desconhecida' } }, 404);
    });
  })
  .listen(PORT, () => console.log(`fake groq na porta ${PORT}`));
