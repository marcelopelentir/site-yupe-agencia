/**
 * YuPe Agência · Leads do site (Google Apps Script)
 * ------------------------------------------------------------
 * Recebe os envios do quiz do site (yupeagencia.com.br) e grava
 * na planilha "Leads do site · YuPe" (Drive YuPe Agência 2027).
 *
 * Abas usadas (criadas sozinhas se não existirem):
 *  - Leads      → quem completou o quiz, já classificado
 *  - Abandonos  → quem começou o quiz e saiu sem enviar
 *
 * Classificação (coluna "Temperatura" da aba Leads):
 *  - Frio:   prazo "Sem pressa, planejando" OU verba "Até R$ 1.000"
 *  - Quente: prazo "O quanto antes" ou "Em até 15 dias"
 *            E verba de "R$ 1.000 a R$ 3.000" para cima
 *  - Morno:  todo o resto
 *
 * Como publicar:
 *  Implantar → Nova implantação → Tipo: App da Web
 *  Executar como: Eu · Quem pode acessar: Qualquer pessoa
 *  Copiar a URL que termina com /exec e colar em CRM_URL no script.js.
 * ------------------------------------------------------------ */

var ABA_LEADS = 'Leads';
var ABA_ABANDONOS = 'Abandonos';

var CAB_LEADS = ['Data', 'Temperatura', 'Nome', 'WhatsApp', 'Empresa', 'Serviço',
                 'Objetivo', 'Momento', 'Prazo', 'Verba', 'Mensagem', 'Origem', 'Status'];
var CAB_ABANDONOS = ['Data', 'Parou no passo', 'Serviço', 'Objetivo', 'Momento', 'Prazo', 'Verba'];

function doPost(e) {
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var d = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    var agora = new Date();

    if (d.tipo === 'abandonado') {
      aba_(ABA_ABANDONOS, CAB_ABANDONOS).appendRow([
        agora, d.passo || '', d.servico || '', d.objetivo || '',
        d.momento || '', d.prazo || '', d.verba || ''
      ]);
    } else {
      aba_(ABA_LEADS, CAB_LEADS).appendRow([
        agora, temperatura_(d), d.nome || '', texto_(d.whatsapp), d.empresa || '',
        d.servico || '', d.objetivo || '', d.momento || '', d.prazo || '',
        d.verba || '', d.mensagem || '', d.origem || 'site-quiz', 'Novo'
      ]);
    }
    return ContentService.createTextOutput('ok');
  } catch (err) {
    return ContentService.createTextOutput('erro: ' + err);
  } finally {
    lock.releaseLock();
  }
}

/* Abrir a URL /exec no navegador mostra se o app está no ar. */
function doGet() {
  return ContentService.createTextOutput('YuPe · leads do site: no ar');
}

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

/* Rode uma vez pelo editor para testar: grava um lead e um abandono de teste. */
function testar() {
  doPost({ postData: { contents: JSON.stringify({
    tipo: 'completo', origem: 'teste', nome: 'Teste YuPe', whatsapp: '(41) 99999-9999',
    servico: 'Landing page', objetivo: 'Gerar contatos', momento: 'Tenho textos e referências',
    prazo: 'O quanto antes', verba: 'R$ 1.000 a R$ 3.000'
  }) } });
  doPost({ postData: { contents: JSON.stringify({
    tipo: 'abandonado', passo: 3, servico: 'Site institucional', objetivo: 'Apresentar a empresa'
  }) } });
}
