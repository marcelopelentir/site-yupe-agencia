/**
 * YuPe Agência · Leads do site (Google Apps Script)
 * ------------------------------------------------------------
 * Recebe os envios do quiz do site (yupeagencia.com.br) e:
 *  1. grava na planilha "Leads do site · YuPe" (Drive YuPe Agência 2027);
 *  2. cria ou atualiza o lead no Notion, database "CRM · Leads".
 *
 * Abas da planilha (criadas sozinhas se não existirem):
 *  - Leads      → quem completou o quiz, já classificado
 *  - Abandonos  → quem começou o quiz e saiu sem enviar
 *  - Erros      → falhas ao gravar no Notion (o lead segue na aba Leads)
 *
 * Segurança:
 *  - O token do Notion fica SÓ em Propriedades do script (chave NOTION_TOKEN).
 *    Nunca no código, nunca no repositório, nunca no navegador.
 *    Configurar: Editor do Apps Script → Configurações do projeto (engrenagem)
 *    → Propriedades do script → Adicionar: NOTION_TOKEN = (token da integração).
 *  - Anti-spam: campo-isca "site" (pessoas não veem; robô preenche) e limite
 *    de envios. O Apps Script não recebe o IP de quem envia, então o limite é
 *    por número de WhatsApp (3 a cada 10 min) e geral (40 por hora).
 *
 * Classificação (coluna "Temperatura" da aba Leads):
 *  - Frio:   prazo "Sem pressa, planejando" OU verba "Até R$ 1.000"
 *  - Quente: prazo "O quanto antes" ou "Em até 15 dias"
 *            E verba de "R$ 1.000 a R$ 3.000" para cima
 *  - Morno:  todo o resto
 *
 * Como publicar uma versão nova:
 *  Implantar → Gerenciar implantações → lápis → Versão: Nova versão → Implantar.
 *  (Assim a URL /exec do site continua a mesma.)
 * ------------------------------------------------------------ */

var ABA_LEADS = 'Leads';
var ABA_ABANDONOS = 'Abandonos';
var ABA_ERROS = 'Erros';

var CAB_LEADS = ['Data', 'Temperatura', 'Nome', 'WhatsApp', 'Empresa', 'Serviço',
                 'Objetivo', 'Momento', 'Prazo', 'Verba', 'Mensagem', 'Origem', 'Status'];
var CAB_ABANDONOS = ['Data', 'Parou no passo', 'Serviço', 'Objetivo', 'Momento', 'Prazo', 'Verba'];
var CAB_ERROS = ['Data', 'Nome', 'WhatsApp', 'Erro'];

/* Notion · YuPe Central de Gestão · CRM · Leads */
var NOTION_DATA_SOURCE = '42dcb184-548c-816d-85f6-000b2ca87008';
var NOTION_VERSAO = '2025-09-03';

/* Serviço do quiz → opção "Oferta" do CRM ("Ainda não sei" fica sem oferta) */
var OFERTAS = {
  'Landing page': 'Landing page',
  'Site institucional': 'Site institucional',
  'E-commerce': 'E-commerce',
  'Gestão de redes sociais': 'Gestão de redes',
  'Tráfego pago': 'Tráfego pago',
  'Combo redes + tráfego': 'Combo'
};

function doPost(e) {
  var d;
  try {
    d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
  } catch (err) {
    return resposta_('erro: json');
  }

  // campo-isca preenchido = robô. Responde "ok" e não grava nada.
  if (d.site) return resposta_('ok');

  if (d.tipo !== 'abandonado' && !dentroDoLimite_(d)) return resposta_('limite');

  var lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    var agora = new Date();

    if (d.tipo === 'abandonado') {
      aba_(ABA_ABANDONOS, CAB_ABANDONOS).appendRow([
        agora, d.passo || '', d.servico || '', d.objetivo || '',
        d.momento || '', d.prazo || '', d.verba || ''
      ]);
      return resposta_('ok');
    }

    // 1) planilha: cópia de segurança, sempre
    aba_(ABA_LEADS, CAB_LEADS).appendRow([
      agora, temperatura_(d), d.nome || '', texto_(d.whatsapp), d.empresa || '',
      d.servico || '', d.objetivo || '', d.momento || '', d.prazo || '',
      d.verba || '', d.mensagem || '', d.origem || 'site-quiz', 'Novo'
    ]);

    // 2) Notion: se falhar, registra o erro e segue (o site abre o WhatsApp igual)
    try {
      var r = salvarNoNotion_(d, agora);
      return resposta_('ok ' + r);
    } catch (err) {
      console.error('Notion: ' + err);
      aba_(ABA_ERROS, CAB_ERROS).appendRow([agora, d.nome || '', texto_(d.whatsapp), String(err)]);
      return resposta_('ok planilha; notion falhou');
    }
  } catch (err) {
    console.error('doPost: ' + err);
    return resposta_('erro: ' + err);
  } finally {
    lock.releaseLock();
  }
}

/* Abrir a URL /exec no navegador mostra se o app está no ar. */
function doGet() {
  var temToken = !!PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  return resposta_('YuPe · leads do site: no ar · Notion ' + (temToken ? 'configurado' : 'SEM TOKEN'));
}

/* ---------------- Notion ---------------- */

function salvarNoNotion_(d, agora) {
  var token = PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  if (!token) throw new Error('NOTION_TOKEN não configurado nas Propriedades do script');

  var zap = normalizarZap_(d.whatsapp);
  var notaNova = montarNota_(d, agora);
  var existente = buscarPorZap_(token, zap.digitos);

  if (existente) {
    // já existe: não duplica, só acrescenta o diagnóstico. Etapa fica como está.
    var antigas = textoRico_(existente.properties['Notas']);
    var notas = antigas ? antigas + '\n\n' + notaNova : notaNova;
    notion_(token, 'patch', '/pages/' + existente.id, {
      properties: { 'Notas': { rich_text: pedacos_(notas) } }
    });
    return 'atualizado';
  }

  var nome = (d.nome || '').trim();
  var empresa = (d.empresa || '').trim() || nome || 'Lead do site';
  var props = {
    'Empresa': { title: [{ text: { content: empresa.slice(0, 200) } }] },
    'Contato': { rich_text: pedacos_(nome) },
    'WhatsApp': { phone_number: zap.formatado || null },
    'Etapa': { status: { name: 'Na base' } },
    'Canal': { select: { name: 'WhatsApp agência' } },
    'Origem': { select: { name: 'Site YuPe' } },
    'Notas': { rich_text: pedacos_(notaNova) }
  };
  var oferta = OFERTAS[d.servico];
  if (oferta) props['Oferta'] = { select: { name: oferta } };
  // 1º contato fica vazio de propósito: a data entra quando a conversa acontecer.

  notion_(token, 'post', '/pages', {
    parent: { type: 'data_source_id', data_source_id: NOTION_DATA_SOURCE },
    properties: props
  });
  return 'criado';
}

/* Procura lead com o mesmo WhatsApp. No CRM há números como "+5541999998888"
   e "+55 41 99999-8888", então busca pelos 4 últimos dígitos e compara só os números. */
function buscarPorZap_(token, digitos) {
  if (!digitos || digitos.length < 8) return null;
  var res = notion_(token, 'post', '/data_sources/' + NOTION_DATA_SOURCE + '/query', {
    filter: { property: 'WhatsApp', phone_number: { contains: digitos.slice(-4) } },
    page_size: 100
  });
  var alvo = chaveZap_(digitos);
  var lista = res.results || [];
  for (var i = 0; i < lista.length; i++) {
    var p = lista[i].properties['WhatsApp'];
    var num = p && p.phone_number ? String(p.phone_number).replace(/\D/g, '') : '';
    if (num && chaveZap_(num) === alvo) return lista[i];
  }
  return null;
}

/* DDD + últimos 8 dígitos: casa "41 9 9999-8888" com "41 9999-8888". */
function chaveZap_(digitos) {
  var n = digitos.replace(/^55(?=\d{10,11}$)/, '');
  return n.slice(0, 2) + n.slice(-8);
}

/* "(41) 9 8720-6631" → "+55 41 98720-6631" */
function normalizarZap_(v) {
  var d = String(v || '').replace(/\D/g, '');
  if ((d.length === 12 || d.length === 13) && d.indexOf('55') === 0) d = d.slice(2);
  if (d.length === 10 || d.length === 11) {
    var ddd = d.slice(0, 2), num = d.slice(2);
    var meio = num.length - 4;
    return { digitos: d, formatado: '+55 ' + ddd + ' ' + num.slice(0, meio) + '-' + num.slice(meio) };
  }
  return { digitos: d, formatado: d ? '+' + d : '' };
}

function montarNota_(d, agora) {
  var quando = Utilities.formatDate(agora, 'America/Sao_Paulo', 'dd/MM/yyyy HH:mm');
  var L = ['Diagnóstico do site · ' + quando];
  L.push('Serviço: ' + (d.servico || '-'));
  L.push('Objetivo: ' + (d.objetivo || '-'));
  L.push('Momento: ' + (d.momento || '-'));
  L.push('Prazo: ' + (d.prazo || '-'));
  L.push('Investimento previsto: ' + (d.verba || '-'));
  L.push('O que a empresa vende: ' + ((d.mensagem || '').trim() || '-'));
  if (d.empresa) L.push('Empresa informada: ' + d.empresa);
  return L.join('\n');
}

function notion_(token, metodo, caminho, corpo) {
  var r = UrlFetchApp.fetch('https://api.notion.com/v1' + caminho, {
    method: metodo,
    contentType: 'application/json',
    headers: { 'Authorization': 'Bearer ' + token, 'Notion-Version': NOTION_VERSAO },
    payload: JSON.stringify(corpo),
    muteHttpExceptions: true
  });
  var cod = r.getResponseCode();
  var txt = r.getContentText();
  if (cod >= 300) throw new Error('Notion ' + cod + ': ' + txt.slice(0, 300));
  return JSON.parse(txt);
}

/* O Notion aceita até 2.000 caracteres por bloco de texto. */
function pedacos_(t) {
  t = String(t || '');
  if (!t) return [];
  var out = [];
  for (var i = 0; i < t.length && out.length < 90; i += 1900) {
    out.push({ text: { content: t.slice(i, i + 1900) } });
  }
  return out;
}

function textoRico_(prop) {
  if (!prop || !prop.rich_text) return '';
  return prop.rich_text.map(function (x) { return x.plain_text || ''; }).join('');
}

/* ---------------- Anti-spam ---------------- */

function dentroDoLimite_(d) {
  var cache = CacheService.getScriptCache();
  var geral = Number(cache.get('envios_hora') || 0);
  if (geral >= 40) return false;
  cache.put('envios_hora', String(geral + 1), 3600);

  var digitos = String(d.whatsapp || '').replace(/\D/g, '');
  if (digitos) {
    var chave = 'zap_' + digitos.slice(-11);
    var n = Number(cache.get(chave) || 0);
    if (n >= 3) return false;
    cache.put(chave, String(n + 1), 600);
  }
  return true;
}

/* ---------------- Planilha ---------------- */

function temperatura_(d) {
  var prazo = d.prazo || '';
  var verba = d.verba || '';
  var semVerba = verba === 'Até R$ 1.000';
  var semPressa = prazo === 'Sem pressa, planejando';
  if (semPressa || semVerba) return 'Frio';

  var urgente = prazo === 'O quanto antes' || prazo === 'Em até 15 dias';
  var temVerba = verba === 'R$ 1.000 a R$ 3.000' ||
                 verba === 'R$ 3.000 a R$ 6.000' ||
                 verba === 'Acima de R$ 6.000';
  if (urgente && temVerba) return 'Quente';

  return 'Morno';
}

/* Guarda o WhatsApp como texto, para a planilha não comer o zero nem virar número. */
function texto_(v) {
  return v ? "'" + String(v) : '';
}

function aba_(nome, cabecalho) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(nome);
  if (!sh) {
    sh = ss.insertSheet(nome);
    sh.appendRow(cabecalho);
    sh.setFrozenRows(1);
    sh.getRange(1, 1, 1, cabecalho.length).setFontWeight('bold');
  }
  return sh;
}

function resposta_(t) {
  return ContentService.createTextOutput(t);
}

/* ---------------- Testes (rodar pelo editor) ---------------- */

/* Confere se o token está certo e a database foi compartilhada com a integração. */
function testarNotion() {
  var token = PropertiesService.getScriptProperties().getProperty('NOTION_TOKEN');
  if (!token) throw new Error('Falta NOTION_TOKEN em Propriedades do script');
  var r = notion_(token, 'post', '/data_sources/' + NOTION_DATA_SOURCE + '/query', { page_size: 1 });
  console.log('Notion OK · leads lidos: ' + (r.results || []).length);
}

/* Grava um lead de teste (planilha + Notion). Rode duas vezes para ver a deduplicação. */
function testar() {
  var r = doPost({ postData: { contents: JSON.stringify({
    tipo: 'completo', origem: 'teste', nome: 'Teste YuPe', whatsapp: '(41) 90000-0001',
    empresa: 'Lead de teste (pode apagar)', servico: 'Landing page', objetivo: 'Gerar contatos',
    momento: 'Tenho textos e referências', prazo: 'O quanto antes', verba: 'R$ 1.000 a R$ 3.000',
    mensagem: 'Teste do formulário do site'
  }) } });
  console.log(r.getContent());
}
