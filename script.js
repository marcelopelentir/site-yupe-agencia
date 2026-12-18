/* ============================================
   YuPe Agência — script.js
   Topo, menu, animação, quiz, planilha, Pixel e cookies
============================================ */
(function () {
  'use strict';

  var WHATSAPP = '5541987206631';

  /* ---------- CRM: planilha via Google Apps Script ----------
     Planilha "Leads do site · YuPe" no Drive YuPe Agência 2027.
     URL do app da web do Apps Script (termina com /exec).
     Deixando vazio, o site funciona igual e não envia nada.
     Código do Apps Script: arquivo apps-script.gs neste repositório.
  ------------------------------------------------------------ */
  var CRM_URL = 'https://script.google.com/macros/s/AKfycbxP7y9BCgugPB77vJxUBDvVnE875n0GAnzEoVmhhAqpEWcYW2fxrDdJz4X1nczzAXGwlw/exec';

  /* Envia sem travar o site. Se o CRM cair, o lead vai pro
     WhatsApp do mesmo jeito: o envio é paralelo, não bloqueante. */
  function enviarCRM(payload, usarBeacon) {
    if (!CRM_URL) return;

    var corpo = JSON.stringify(payload);

    try {
      // ao sair da página, o fetch é cancelado. sendBeacon não é.
      if (usarBeacon && navigator.sendBeacon) {
        navigator.sendBeacon(CRM_URL, new Blob([corpo], { type: 'text/plain;charset=utf-8' }));
        return;
      }

      // text/plain evita o preflight, que o Apps Script não responde
      fetch(CRM_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: corpo,
        keepalive: true
      }).catch(function () {});
    } catch (e) {}
  }

  /* Registro do lead completo: espera o servidor gravar no CRM
     (Notion + planilha) e depois chama `pronto`. Se der erro ou
     passar de 4 segundos, chama `pronto` do mesmo jeito: o lead
     nunca fica sem WhatsApp por causa do registro. */
  function registrarLead(payload, pronto) {
    var feito = false;
    function seguir() { if (!feito) { feito = true; pronto(); } }

    if (!CRM_URL || !window.fetch) { enviarCRM(payload, true); seguir(); return; }

    var limite = setTimeout(seguir, 4000);
    try {
      fetch(CRM_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(payload),
        keepalive: true
      }).then(function () { clearTimeout(limite); seguir(); })
        .catch(function () { clearTimeout(limite); seguir(); });
    } catch (e) { clearTimeout(limite); seguir(); }
  }

  /* ---------- 00. CONSENTIMENTO E META PIXEL (LGPD) ----------
     O pixel só é carregado depois do aceite. Sem consentimento,
     nenhum rastreamento roda e nenhum evento é enviado ao Meta.
  ------------------------------------------------------------ */
  var PIXEL_ID = '1538909137732787';
  var CHAVE_CONSENTIMENTO = 'yupe_cookies';
  var pixelCarregado = false;
  var filaEventos = [];

  function consentimento() {
    try { return localStorage.getItem(CHAVE_CONSENTIMENTO); }
    catch (e) { return null; }
  }

  function carregarPixel() {
    if (pixelCarregado) return;
    pixelCarregado = true;

    /* código oficial do Meta, injetado só agora */
    !function (f, b, e, v, n, t, s) {
      if (f.fbq) return; n = f.fbq = function () {
        n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
      };
      if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0';
      n.queue = []; t = b.createElement(e); t.async = !0;
      t.src = v; s = b.getElementsByTagName(e)[0];
      s.parentNode.insertBefore(t, s);
    }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');

    window.fbq('init', PIXEL_ID);
    window.fbq('track', 'PageView');

    // dispara o que aconteceu antes do aceite
    filaEventos.forEach(function (ev) {
      window.fbq(ev.custom ? 'trackCustom' : 'track', ev.nome, ev.dados);
    });
    filaEventos = [];
  }

  /* Se ainda não houve aceite, o evento fica na fila.
     Se o visitante recusou, o evento é descartado. */
  function track(nome, dados, custom) {
    var escolha = consentimento();
    if (escolha === 'recusado') return;

    if (!pixelCarregado) {
      if (escolha === 'aceito') carregarPixel();
      else { filaEventos.push({ nome: nome, dados: dados || {}, custom: custom }); return; }
    }

    if (typeof window.fbq !== 'function') return;
    try { window.fbq(custom ? 'trackCustom' : 'track', nome, dados || {}); }
    catch (e) {}
  }

  /* ---------- 01. HEADER: borda ao rolar ---------- */
  var header = document.getElementById('header');
  if (header) {
    var onScroll = function () {
      header.classList.toggle('scrolled', window.scrollY > 8);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  /* ---------- 02. MENU MOBILE ---------- */
  var burger = document.getElementById('burger');
  var nav = document.getElementById('nav');

  if (burger && nav) {
    var setMenu = function (open) {
      nav.classList.toggle('open', open);
      burger.setAttribute('aria-expanded', open ? 'true' : 'false');
      burger.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
      document.body.style.overflow = open ? 'hidden' : '';
    };

    burger.addEventListener('click', function () {
      setMenu(!nav.classList.contains('open'));
    });

    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', function () { setMenu(false); });
    });

    // fecha com ESC
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('open')) setMenu(false);
    });

    // fecha ao voltar pro desktop
    window.addEventListener('resize', function () {
      if (window.innerWidth > 940 && nav.classList.contains('open')) setMenu(false);
    });
  }

  /* ---------- 03. ANIMAÇÕES AO ROLAR ----------
     Com GSAP + ScrollTrigger: títulos sobem palavra por palavra, blocos
     deslizam em sequência e imagens se revelam de baixo para cima.
     Sem as bibliotecas (ou com movimento reduzido), cai no reveal simples.
     Tudo é reversível: ao subir a página, os elementos saem de novo. */
  var revealEls = document.querySelectorAll('.reveal');
  var semMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function revealSimples() {
    if (!('IntersectionObserver' in window)) {
      revealEls.forEach(function (el) { el.classList.add('in'); });
      return;
    }
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) { entry.target.classList.add('in'); io.unobserve(entry.target); }
      });
    }, { threshold: 0.1, rootMargin: '0px 0px -40px 0px' });
    revealEls.forEach(function (el, i) {
      el.style.transitionDelay = (Math.min(i, 5) * 70) + 'ms';
      io.observe(el);
    });
  }

  // envolve cada palavra numa máscara; elementos internos (ex.: .grad) viram um bloco só
  function separarPalavras(el) {
    var partes = [];
    Array.prototype.slice.call(el.childNodes).forEach(function (no) {
      if (no.nodeType === 3) {
        no.textContent.split(/(\s+)/).forEach(function (t) {
          if (!t) return;
          if (/^\s+$/.test(t)) { partes.push(document.createTextNode(' ')); return; }
          var ultima = partes[partes.length - 1];
          if (/^[.,;:!?…]+$/.test(t) && ultima && ultima.className === 'w-mask') {
            // pontuação gruda na palavra anterior (não cai sozinha na linha)
            var alvo = ultima.lastChild;
            if (alvo && alvo.classList && alvo.classList.length > 1) {
              alvo.appendChild(document.createTextNode(t)); // ex.: ponto dentro do trecho em degradê
            } else {
              alvo.textContent += t;
            }
            return;
          }
          var m = document.createElement('span'); m.className = 'w-mask';
          var w = document.createElement('span'); w.className = 'w'; w.textContent = t;
          m.appendChild(w); partes.push(m);
        });
      } else if (no.nodeType === 1 && no.tagName !== 'BR') {
        var m2 = document.createElement('span'); m2.className = 'w-mask';
        no.classList.add('w'); m2.appendChild(no); partes.push(m2);
      } else {
        partes.push(no);
      }
    });
    el.textContent = '';
    partes.forEach(function (p) { el.appendChild(p); });
    return el.querySelectorAll('.w');
  }

  function animacoesGsap() {
    gsap.registerPlugin(ScrollTrigger);
    document.documentElement.classList.add('gsap');

    // 1) títulos: palavra por palavra
    var titulos = document.querySelectorAll('.hero-title, .secao-title, .final-title, .reels-titulo');
    titulos.forEach(function (t) {
      var palavras = separarPalavras(t);
      var noTopo = t.classList.contains('hero-title');
      gsap.from(palavras, {
        yPercent: 110, duration: 0.9, ease: 'expo.out', stagger: 0.04, delay: noTopo ? 0.15 : 0,
        scrollTrigger: noTopo ? null : { trigger: t, start: 'top 88%', toggleActions: 'play none none reverse' }
      });
    });

    // 2) mídia: revela de baixo para cima, com a imagem assentando
    var midias = gsap.utils.toArray('.hero-mock .browser, .caso-midia .browser, .card-video-midia, .reel-card, .socio-foto');
    midias.forEach(function (m) {
      gsap.fromTo(m, { clipPath: 'inset(100% 0% 0% 0% round 16px)' }, {
        clipPath: 'inset(0% 0% 0% 0% round 16px)', duration: 1.1, ease: 'expo.out',
        scrollTrigger: { trigger: m, start: 'top 90%', toggleActions: 'play none none reverse' }
      });
      var img = m.querySelector('img, video');
      if (img) gsap.from(img, { scale: 1.18, duration: 1.4, ease: 'expo.out', scrollTrigger: { trigger: m, start: 'top 90%', toggleActions: 'play none none reverse' } });
    });

    // 3) demais blocos: deslizam em sequência, em lotes
    var titulosSet = Array.prototype.slice.call(titulos);
    var blocos = Array.prototype.filter.call(revealEls, function (el) { return titulosSet.indexOf(el) === -1; });
    // aparecem ao descer e somem de novo ao subir, como na referência
    gsap.set(blocos, { y: 46, autoAlpha: 0 });
    ScrollTrigger.batch(blocos, {
      start: 'top 92%',
      onEnter: function (lote) { gsap.to(lote, { y: 0, autoAlpha: 1, duration: 0.9, ease: 'power3.out', stagger: 0.08, overwrite: 'auto' }); },
      onLeaveBack: function (lote) { gsap.to(lote, { y: 46, autoAlpha: 0, duration: 0.5, ease: 'power2.in', stagger: 0.04, overwrite: 'auto' }); }
    });

    // 4) parallax leve nos prints do Instagram (só no computador)
    if (window.matchMedia('(min-width: 960px)').matches) {
      gsap.utils.toArray('.caso-insta, .hero-insta').forEach(function (el) {
        gsap.fromTo(el, { y: 40 }, { y: -40, ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'bottom top', scrub: true } });
      });
    }

    // 5) linha que cresce embaixo do rótulo de cada seção
    gsap.utils.toArray('.label').forEach(function (l) {
      gsap.from(l, { '--linha-label': 0, duration: 0.9, ease: 'power2.out', scrollTrigger: { trigger: l, start: 'top 92%', toggleActions: 'play none none reverse' } });
    });
  }

  if (!semMovimento && window.gsap && window.ScrollTrigger) {
    animacoesGsap();
  } else {
    revealSimples();
  }

  /* ---------- 04. QUIZ DE QUALIFICAÇÃO ---------- */
  var quiz = document.getElementById('quiz');

  if (quiz) {
    var panel    = quiz.querySelector('.quiz-panel');
    var body     = document.getElementById('quiz-body');
    var steps    = quiz.querySelectorAll('.qstep');
    var elBar    = document.getElementById('quiz-bar');
    var elCur    = document.getElementById('quiz-cur');
    var elBack   = document.getElementById('quiz-back');
    var elNext   = document.getElementById('quiz-next');
    var elErr    = document.getElementById('quiz-err');

    var TOTAL = steps.length;
    var passo = 1;
    var ultimoFoco = null;
    var enviado = false;          // já virou lead completo
    var abandonoRegistrado = false; // evita gravar duas vezes

    var dados = {
      servico: '', objetivo: '', momento: '', prazo: '', verba: '',
      nome: '', whatsapp: '', empresa: '', mensagem: '', site: ''
    };

    function pad(n) { return (n < 10 ? '0' : '') + n; }

    /* --- o passo atual está completo? --- */
    function passoOk() {
      if (passo === 1) return !!dados.servico;
      if (passo === 2) return !!dados.objetivo;
      if (passo === 3) return !!dados.momento;
      if (passo === 4) return !!dados.prazo && !!dados.verba;
      if (passo === 5) {
        return dados.nome.trim().length > 1 &&
               dados.whatsapp.replace(/\D/g, '').length >= 10;
      }
      return false;
    }

    /* --- redesenha --- */
    function render() {
      steps.forEach(function (s) {
        s.classList.toggle('is-active', Number(s.dataset.step) === passo);
      });

      elBar.style.width = ((passo / TOTAL) * 100) + '%';
      elCur.textContent = pad(passo);
      elBack.classList.toggle('is-on', passo > 1);

      elNext.innerHTML = (passo === TOTAL)
        ? 'Pedir orçamento no WhatsApp <span class="arw">→</span>'
        : 'Continuar <span class="arw">→</span>';

      elNext.disabled = !passoOk();
      if (body) body.scrollTop = 0;
    }

    /* --- abrir e fechar --- */
    function abrir(servico) {
      ultimoFoco = document.activeElement;
      quiz.hidden = false;
      document.body.style.overflow = 'hidden';

      if (servico) {
        var alvo = quiz.querySelector('.qopt[data-value="' + servico + '"]');
        if (alvo) {
          marcar(alvo);
          passo = 2;
        }
      }

      render();
      setTimeout(function () { panel.focus(); }, 60);

      track('QuizIniciado', { servico: servico || 'nao definido' }, true);
    }

    function fechar() {
      quiz.hidden = true;
      document.body.style.overflow = '';
      if (ultimoFoco) ultimoFoco.focus();
    }

    /* --- zera tudo (usado depois de enviar) --- */
    function resetar() {
      Object.keys(dados).forEach(function (k) { dados[k] = ''; });
      quiz.querySelectorAll('.qopt').forEach(function (o) { o.classList.remove('is-picked'); });
      quiz.querySelectorAll('input[data-field], textarea[data-field]').forEach(function (el) { el.value = ''; });
      if (elErr) elErr.hidden = true;
      passo = 1;
      render();
    }

    /* --- abandono: quem começou o quiz e foi embora ---
       Fechar o modal não conta, porque a pessoa pode reabrir.
       O que conta é sair da página sem ter enviado.
       É isso que mostra em qual pergunta as pessoas travam. */
    function registrarAbandono() {
      if (enviado || abandonoRegistrado) return;
      if (!dados.servico) return; // nem chegou a responder nada

      abandonoRegistrado = true;
      enviarCRM({
        tipo: 'abandonado',
        passo: passo,
        servico: dados.servico,
        objetivo: dados.objetivo,
        momento: dados.momento,
        prazo: dados.prazo,
        verba: dados.verba
      }, true); // true = sendBeacon, sobrevive ao fechamento da aba
    }

    window.addEventListener('pagehide', registrarAbandono);
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') registrarAbandono();
    });

    /* --- marcar opção --- */
    function marcar(btn) {
      var grupo = btn.closest('.qopts');
      grupo.querySelectorAll('.qopt').forEach(function (o) {
        o.classList.remove('is-picked');
      });
      btn.classList.add('is-picked');
      dados[grupo.dataset.field] = btn.dataset.value;
    }

    /* --- mensagem que chega no seu WhatsApp --- */
    function montarMensagem() {
      var L = [];
      L.push('Olá! Vim pelo site da YuPe.');
      L.push('');
      L.push('Preciso de: ' + dados.servico);
      L.push('Objetivo: ' + dados.objetivo);
      L.push('Momento: ' + dados.momento);
      L.push('Prazo: ' + dados.prazo);
      L.push('Investimento previsto: ' + dados.verba);
      L.push('');
      L.push('Nome: ' + dados.nome);
      if (dados.empresa) L.push('Empresa: ' + dados.empresa);
      L.push('WhatsApp: ' + dados.whatsapp);
      if (dados.mensagem) {
        L.push('');
        L.push('Sobre o negócio: ' + dados.mensagem);
      }
      return L.join('\n');
    }

    /* --- opções --- */
    quiz.querySelectorAll('.qopt').forEach(function (btn) {
      btn.addEventListener('click', function () {
        marcar(btn);
        elNext.disabled = !passoOk();

        // passos de escolha única avançam sozinhos
        if (passo < 4 && passoOk()) {
          setTimeout(function () {
            if (passo < TOTAL) { passo++; render(); }
          }, 220);
        }
      });
    });

    /* --- campos de texto --- */
    quiz.querySelectorAll('input[data-field], textarea[data-field]').forEach(function (el) {
      el.addEventListener('input', function () {
        dados[el.dataset.field] = el.value;
        elNext.disabled = !passoOk();
        if (elErr && !elErr.hidden && passoOk()) elErr.hidden = true;
      });
    });

    /* --- continuar / enviar --- */
    elNext.addEventListener('click', function () {
      if (!passoOk()) {
        if (passo === TOTAL && elErr) elErr.hidden = false;
        return;
      }

      if (passo < TOTAL) {
        passo++;
        render();
        if (passo === TOTAL) {
          var primeiro = document.getElementById('q-nome');
          if (primeiro) setTimeout(function () { primeiro.focus(); }, 80);
        }
        return;
      }

      // evento de conversão: é ele que deixa o Meta otimizar campanha
      track('Lead', {
        content_name: dados.servico,
        content_category: dados.objetivo,
        prazo: dados.prazo,
        faixa_verba: dados.verba
      });

      var linkZap = 'https://wa.me/' + WHATSAPP + '?text=' + encodeURIComponent(montarMensagem());

      // Abre a aba já no clique (senão o navegador bloqueia o pop-up)
      // e só manda para o WhatsApp depois que o lead foi registrado.
      var aba = null;
      try { aba = window.open('', '_blank'); } catch (e) {}
      if (aba) {
        try { aba.document.title = 'Abrindo o WhatsApp…'; aba.document.body.innerHTML = '<p style="font:16px sans-serif;padding:24px">Abrindo o WhatsApp…</p>'; } catch (e) {}
      }

      registrarLead({
        tipo: 'completo',
        origem: 'site-quiz',
        nome: dados.nome,
        whatsapp: dados.whatsapp,
        empresa: dados.empresa,
        servico: dados.servico,
        objetivo: dados.objetivo,
        momento: dados.momento,
        prazo: dados.prazo,
        verba: dados.verba,
        mensagem: dados.mensagem,
        site: dados.site, // campo-isca anti-spam
        enviadoEm: new Date().toISOString()
      }, function () {
        // registrou, falhou ou demorou: o WhatsApp abre de qualquer jeito
        if (aba && !aba.closed) aba.location.href = linkZap;
        else window.location.href = linkZap;
      });
      enviado = true;

      fechar();
      resetar();
    });

    elBack.addEventListener('click', function () {
      if (passo > 1) { passo--; render(); }
    });

    /* --- gatilhos do site --- */
    document.querySelectorAll('[data-open-quiz]').forEach(function (btn) {
      btn.addEventListener('click', function (e) {
        e.preventDefault();
        abrir(btn.dataset.service || '');
      });
    });

    /* --- fechar --- */
    quiz.querySelectorAll('[data-close-quiz]').forEach(function (el) {
      el.addEventListener('click', fechar);
    });

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && !quiz.hidden) fechar();
    });

    /* --- prende o foco dentro do modal --- */
    quiz.addEventListener('keydown', function (e) {
      if (e.key !== 'Tab' || quiz.hidden) return;
      var foco = panel.querySelectorAll('button:not([disabled]), input, textarea, a[href]');
      if (!foco.length) return;
      var primeiro = foco[0], ultimo = foco[foco.length - 1];
      if (e.shiftKey && document.activeElement === primeiro) {
        e.preventDefault(); ultimo.focus();
      } else if (!e.shiftKey && document.activeElement === ultimo) {
        e.preventDefault(); primeiro.focus();
      }
    });

    panel.setAttribute('tabindex', '-1');
  }

  /* ---------- 05. WHATSAPP DIRETO: também é lead ---------- */
  // Quem pula o quiz e chama no zap não pode sumir do radar do pixel.
  document.querySelectorAll('a[href*="wa.me"]').forEach(function (link) {
    link.addEventListener('click', function () {
      var onde = link.classList.contains('fab') ? 'botao flutuante'
               : link.closest('.footer') ? 'rodape'
               : link.closest('.header') ? 'topo'
               : 'pagina';
      track('Contact', { origem: onde });
    });
  });

  /* ---------- 06. BANNER DE COOKIES (LGPD) ---------- */
  var banner = document.getElementById('cookies');

  if (banner) {
    var btnAceitar = document.getElementById('cookies-aceitar');
    var btnRecusar = document.getElementById('cookies-recusar');
    var btnRever = document.getElementById('rever-cookies');

    function salvarEscolha(valor) {
      try { localStorage.setItem(CHAVE_CONSENTIMENTO, valor); } catch (e) {}
      banner.hidden = true;
      if (valor === 'aceito') carregarPixel();
    }

    function mostrarBanner() {
      banner.hidden = false;
    }

    // decide o que fazer ao abrir a página
    var escolha = consentimento();
    if (escolha === 'aceito') {
      carregarPixel();
    } else if (escolha !== 'recusado') {
      // ainda não escolheu: mostra o aviso sem atrapalhar a leitura
      setTimeout(mostrarBanner, 900);
    }

    btnAceitar.addEventListener('click', function () { salvarEscolha('aceito'); });
    btnRecusar.addEventListener('click', function () { salvarEscolha('recusado'); });

    // permite mudar de ideia depois, pelo rodapé
    if (btnRever) {
      btnRever.addEventListener('click', function () {
        try { localStorage.removeItem(CHAVE_CONSENTIMENTO); } catch (e) {}
        filaEventos = [];
        mostrarBanner();
      });
    }
  }

})();
/* ---------- PORTFÓLIO EM VÍDEO E CAPTAÇÃO ----------
   Prévias leves e sem som tocam quando aparecem na tela;
   o clique abre o vídeo completo, com som, em tela cheia. */
(function () {
  'use strict';
  var reduzMovimento = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var economia = navigator.connection && navigator.connection.saveData;
  var comMouse = window.matchMedia('(hover: hover)').matches;

  // 1) prévias: baixam perto da tela, tocam visíveis, pausam fora
  var previas = document.querySelectorAll('video.video-auto[data-src]');
  if ('IntersectionObserver' in window && !reduzMovimento && !economia) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var v = e.target;
        if (e.isIntersecting) {
          if (!v.getAttribute('src')) v.src = v.dataset.src;
          var p = v.play(); if (p && p.catch) p.catch(function () {});
        } else if (v.getAttribute('src')) {
          v.pause();
        }
      });
    }, { rootMargin: '150px 0px', threshold: 0.25 });
    previas.forEach(function (v) { io.observe(v); });
  }

  // 2) modal com o vídeo completo
  var modal = document.getElementById('video-modal');
  if (!modal) return;
  var player = modal.querySelector('.video-modal-player');
  var voltarPara = null;

  function abrirVideo(src, titulo) {
    voltarPara = document.activeElement;
    player.src = src;
    player.setAttribute('aria-label', titulo || 'Vídeo');
    modal.hidden = false;
    document.body.style.overflow = 'hidden';
    var p = player.play(); if (p && p.catch) p.catch(function () {});
    modal.querySelector('[data-fechar-video]').focus();
    if (typeof window.fbq === 'function') window.fbq('trackCustom', 'AssistiuPortfolio', { video: titulo });
  }
  function fecharVideo() {
    player.pause();
    player.removeAttribute('src');
    player.load();
    modal.hidden = true;
    document.body.style.overflow = '';
    if (voltarPara) voltarPara.focus();
  }

  var cards = document.querySelectorAll('.reel-card[data-video]');
  cards.forEach(function (c) {
    c.addEventListener('click', function () { abrirVideo(c.dataset.video, c.dataset.titulo); });
  });
  modal.addEventListener('click', function (e) {
    if (e.target === modal || e.target.closest('[data-fechar-video]')) fecharVideo();
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && !modal.hidden) fecharVideo();
  });

  // 3) cursor "Assistir" sobre os vídeos (só com mouse)
  var cursor = document.querySelector('.cursor-assistir');
  if (cursor && comMouse && !reduzMovimento) {
    document.addEventListener('mousemove', function (e) {
      cursor.style.left = e.clientX + 'px';
      cursor.style.top = e.clientY + 'px';
    }, { passive: true });
    cards.forEach(function (c) {
      c.addEventListener('mouseenter', function () { cursor.classList.add('on'); });
      c.addEventListener('mouseleave', function () { cursor.classList.remove('on'); });
    });
  }
})();
