(() => {
  const configured = Boolean(window.supabase?.createClient && window.RI_SUPABASE_URL && window.RI_SUPABASE_KEY);
  const supabase = configured ? window.supabase.createClient(window.RI_SUPABASE_URL, window.RI_SUPABASE_KEY) : null;
  const illustrationBucket = 'post-illustrations';
  const palette = [
    ['#e8eee5', '#496b50'], ['#f1e4e1', '#a6685e'],
    ['#ece6f1', '#796791'], ['#e3eaf0', '#587286']
  ];
  let authUser = null;
  let posts = [];
  let activeFilter = 'all';
  let authMode = 'login';
  let searchQuery = '';
  let editingPostId = null;
  let notifications = [];
  let notificationOpen = false;
  let notificationError = '';
  let notificationChannel = null;
  let deferredInstallPrompt = null;
  let toastTimer;
  const openCommentIds = new Set();
  const openReplyCommentIds = new Set();
  const drawingCanvas = document.getElementById('drawCanvas');
  const drawingContext = drawingCanvas.getContext('2d');
  let drawingStrokes = [];
  let activeStroke = null;
  let drawingColor = '#315e46';
  let eraserActive = false;
  let activeDrawTool = 'pen';
  let fillShapes = false;
  let drawingUndoActions = [];
  let drawingRedoActions = [];
  let selectedDrawingObject = null;
  let activeTransform = null;
  let draftSaveTimer = null;
  let postBookmarks = [];
  let bookmarkCollections = ['Favorit'];
  let bookmarkPostId = null;
  let originalComposerIllustrationUrl = null;
  let removeComposerIllustration = false;
  let postImagePreviewObjectUrl = null;

  const byId = id => document.getElementById(id);
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  })[char]);
  const initials = name => String(name || '').trim().split(/\s+/).slice(0, 2).map(part => part[0] || '').join('').toUpperCase() || 'RI';
  const profileName = user => user?.user_metadata?.display_name || user?.email?.split('@')[0] || 'Anggota';
  const avatarColors = key => {
    let hash = 0;
    for (const char of String(key || '')) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    return palette[hash % palette.length];
  };
  const person = (name, id) => {
    const [background, foreground] = avatarColors(id || name);
    return { name, initials: initials(name), background, foreground };
  };
  const avatarHTML = (personData, size = '') => {
    const data = personData || person('Ruang Imajinasi', 'ri');
    return `<div class="avatar ${size}" style="background:${esc(data.background)};color:${esc(data.foreground)}">${esc(data.initials || initials(data.name))}</div>`;
  };
  const currentUser = () => authUser ? {
    id: authUser.id,
    email: authUser.email,
    name: profileName(authUser),
    ...person(profileName(authUser), authUser.id)
  } : null;

  function illustrationStoragePath(publicUrl) {
    if (!publicUrl) return null;
    try {
      const imageUrl = new URL(publicUrl);
      const projectUrl = new URL(window.RI_SUPABASE_URL);
      const prefix = `/storage/v1/object/public/${illustrationBucket}/`;
      if (imageUrl.origin !== projectUrl.origin || !imageUrl.pathname.startsWith(prefix)) return null;
      return decodeURIComponent(imageUrl.pathname.slice(prefix.length));
    } catch {
      return null;
    }
  }

  function paintSegment(context, stroke, from, to = from) {
    const x1 = from.x * drawingCanvas.width;
    const y1 = from.y * drawingCanvas.height;
    const x2 = to.x * drawingCanvas.width;
    const y2 = to.y * drawingCanvas.height;
    context.globalCompositeOperation = 'source-over';
    context.strokeStyle = stroke.erase ? '#ffffff' : stroke.color;
    context.fillStyle = stroke.erase ? '#ffffff' : stroke.color;
    context.lineWidth = stroke.width;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    if (x1 === x2 && y1 === y2) {
      context.beginPath();
      context.arc(x1, y1, stroke.width / 2, 0, Math.PI * 2);
      context.fill();
      return;
    }
    context.beginPath();
    context.moveTo(x1, y1);
    context.lineTo(x2, y2);
    context.stroke();
  }

  function paintShape(context, stroke) {
    const start = stroke.points[0];
    const end = stroke.points[stroke.points.length - 1];
    const x1 = start.x * drawingCanvas.width;
    const y1 = start.y * drawingCanvas.height;
    const x2 = end.x * drawingCanvas.width;
    const y2 = end.y * drawingCanvas.height;
    const width = x2 - x1;
    const height = y2 - y1;
    const left = Math.min(x1, x2);
    const top = Math.min(y1, y2);
    const right = Math.max(x1, x2);
    const bottom = Math.max(y1, y2);

    context.save();
    context.strokeStyle = stroke.erase ? '#ffffff' : stroke.color;
    context.fillStyle = stroke.erase ? '#ffffff' : stroke.color;
    context.lineWidth = stroke.width;
    context.lineCap = 'round';
    context.lineJoin = 'round';
    context.beginPath();

    if (stroke.tool === 'line') {
      context.moveTo(x1, y1);
      context.lineTo(x2, y2);
    } else if (stroke.tool === 'arrow') {
      const length = Math.hypot(width, height);
      if (length < 1) {
        context.arc(x1, y1, Math.max(1, stroke.width / 2), 0, Math.PI * 2);
      } else {
        const angle = Math.atan2(height, width);
        const headLength = Math.min(26, Math.max(10, length * 0.32));
        const spread = Math.PI / 6;
        context.moveTo(x1, y1);
        context.lineTo(x2, y2);
        context.moveTo(x2 - headLength * Math.cos(angle - spread), y2 - headLength * Math.sin(angle - spread));
        context.lineTo(x2, y2);
        context.lineTo(x2 - headLength * Math.cos(angle + spread), y2 - headLength * Math.sin(angle + spread));
      }
    } else if (stroke.tool === 'rectangle') {
      context.rect(left, top, right - left, bottom - top);
    } else if (stroke.tool === 'ellipse') {
      context.ellipse((x1 + x2) / 2, (y1 + y2) / 2, Math.max((right - left) / 2, stroke.width / 2), Math.max((bottom - top) / 2, stroke.width / 2), 0, 0, Math.PI * 2);
    } else if (stroke.tool === 'triangle') {
      context.moveTo((left + right) / 2, top);
      context.lineTo(right, bottom);
      context.lineTo(left, bottom);
      context.closePath();
    }

    if (stroke.fill && ['rectangle', 'ellipse', 'triangle'].includes(stroke.tool)) context.fill();
    context.stroke();
    context.restore();
  }

  function paintText(context, stroke) {
    const point = stroke.points[0];
    context.save();
    context.fillStyle = stroke.color;
    context.font = (stroke.fontSize || 24) + 'px Manrope, sans-serif';
    context.textBaseline = 'top';
    context.fillText(stroke.text, point.x * drawingCanvas.width, point.y * drawingCanvas.height);
    context.restore();
  }

  function paintDrawingStroke(context, stroke) {
    if (!stroke.points.length) return;
    if (stroke.tool === 'text') {
      paintText(context, stroke);
      return;
    }
    if (stroke.tool && !['pen', 'eraser'].includes(stroke.tool)) {
      paintShape(context, stroke);
      return;
    }
    paintSegment(context, stroke, stroke.points[0]);
    for (let index = 1; index < stroke.points.length; index += 1) {
      paintSegment(context, stroke, stroke.points[index - 1], stroke.points[index]);
    }
  }

  function getDrawingObjectBounds(stroke) {
    if (stroke.tool === 'text') {
      const point = stroke.points[0];
      drawingContext.save();
      drawingContext.font = (stroke.fontSize || 24) + 'px Manrope, sans-serif';
      const width = Math.max(12, drawingContext.measureText(stroke.text).width);
      drawingContext.restore();
      const left = point.x * drawingCanvas.width;
      const top = point.y * drawingCanvas.height;
      return { left, top, right: left + width, bottom: top + Math.max(14, (stroke.fontSize || 24) * 1.25) };
    }
    const xs = stroke.points.map(point => point.x * drawingCanvas.width);
    const ys = stroke.points.map(point => point.y * drawingCanvas.height);
    const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
    const halfWidth = Math.max(5, (Math.max(...xs) - Math.min(...xs)) / 2);
    const halfHeight = Math.max(5, (Math.max(...ys) - Math.min(...ys)) / 2);
    return { left: centerX - halfWidth, top: centerY - halfHeight, right: centerX + halfWidth, bottom: centerY + halfHeight };
  }

  function paintDrawingSelection() {
    if (!selectedDrawingObject || !drawingStrokes.includes(selectedDrawingObject)) return;
    const bounds = getDrawingObjectBounds(selectedDrawingObject);
    drawingContext.save();
    drawingContext.strokeStyle = '#315e46';
    drawingContext.lineWidth = 1.5;
    drawingContext.setLineDash([5, 4]);
    drawingContext.strokeRect(bounds.left - 4, bounds.top - 4, bounds.right - bounds.left + 8, bounds.bottom - bounds.top + 8);
    drawingContext.setLineDash([]);
    drawingContext.fillStyle = '#ffffff';
    drawingContext.strokeStyle = '#315e46';
    drawingContext.lineWidth = 1.5;
    drawingContext.fillRect(bounds.right, bounds.bottom, 9, 9);
    drawingContext.strokeRect(bounds.right, bounds.bottom, 9, 9);
    drawingContext.restore();
  }

  function redrawCanvas(showSelection = true) {
    drawingContext.clearRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    drawingContext.fillStyle = '#ffffff';
    drawingContext.fillRect(0, 0, drawingCanvas.width, drawingCanvas.height);
    drawingStrokes.forEach(stroke => paintDrawingStroke(drawingContext, stroke));
    if (showSelection) paintDrawingSelection();
    byId('undoDrawing').disabled = drawingUndoActions.length === 0;
    byId('redoDrawing').disabled = drawingRedoActions.length === 0;
    byId('clearDrawing').disabled = drawingStrokes.length === 0;
    byId('deleteDrawingObject').disabled = !selectedDrawingObject;
    byId('drawHint').textContent = selectedDrawingObject
      ? 'Seret untuk memindahkan; tarik kotak sudut untuk mengubah ukuran.'
      : drawingStrokes.length
        ? 'Ilustrasi ini akan tampil bersama post-mu.'
        : 'Pilih alat, lalu gambar di kanvas.';
  }

  function syncDrawingTools() {
    document.querySelectorAll('[data-draw-tool]').forEach(button => {
      const selected = !eraserActive && button.dataset.drawTool === activeDrawTool;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    byId('eraserButton').classList.toggle('selected', eraserActive);
    byId('eraserButton').setAttribute('aria-pressed', String(eraserActive));
    byId('fillShapeButton').classList.toggle('selected', fillShapes);
    byId('fillShapeButton').setAttribute('aria-pressed', String(fillShapes));
    byId('drawingTextControls').hidden = activeDrawTool !== 'text';
    drawingCanvas.style.cursor = activeDrawTool === 'select' ? 'default' : activeDrawTool === 'text' ? 'text' : 'crosshair';
  }

  function drawingPointFromEvent(event) {
    const bounds = drawingCanvas.getBoundingClientRect();
    return {
      x: Math.max(0, Math.min(1, (event.clientX - bounds.left) / bounds.width)),
      y: Math.max(0, Math.min(1, (event.clientY - bounds.top) / bounds.height))
    };
  }

  function copyDrawingPoints(points) {
    return points.map(point => ({ x: point.x, y: point.y }));
  }

  function recordDrawingAction(action) {
    drawingUndoActions.push(action);
    drawingRedoActions = [];
  }

  function applyDrawingAction(action, redo) {
    if (action.type === 'stroke') {
      if (redo) {
        if (!drawingStrokes.includes(action.stroke)) drawingStrokes.push(action.stroke);
      } else {
        const index = drawingStrokes.indexOf(action.stroke);
        if (index >= 0) drawingStrokes.splice(index, 1);
      }
    } else if (action.type === 'clear') {
      drawingStrokes = redo ? [] : action.previous.slice();
    } else if (action.type === 'delete') {
      if (redo) {
        const index = drawingStrokes.indexOf(action.stroke);
        if (index >= 0) drawingStrokes.splice(index, 1);
      } else {
        drawingStrokes.splice(Math.min(action.index, drawingStrokes.length), 0, action.stroke);
      }
    } else if (action.type === 'transform') {
      action.stroke.points = copyDrawingPoints(redo ? action.afterPoints : action.beforePoints);
      if (action.stroke.tool === 'text') action.stroke.fontSize = redo ? action.afterFontSize : action.beforeFontSize;
    }
    selectedDrawingObject = null;
    redrawCanvas();
  }

  function undoCanvasAction() {
    const action = drawingUndoActions.pop();
    if (!action) return;
    applyDrawingAction(action, false);
    drawingRedoActions.push(action);
    redrawCanvas();
    scheduleDraftSave();
  }

  function redoCanvasAction() {
    const action = drawingRedoActions.pop();
    if (!action) return;
    applyDrawingAction(action, true);
    drawingUndoActions.push(action);
    redrawCanvas();
    scheduleDraftSave();
  }

  function findDrawingObject(point) {
    const x = point.x * drawingCanvas.width;
    const y = point.y * drawingCanvas.height;
    for (let index = drawingStrokes.length - 1; index >= 0; index -= 1) {
      const object = drawingStrokes[index];
      const bounds = getDrawingObjectBounds(object);
      if (x >= bounds.left - 8 && x <= bounds.right + 8 && y >= bounds.top - 8 && y <= bounds.bottom + 8) return object;
    }
    return null;
  }

  function isOnResizeHandle(object, point) {
    const bounds = getDrawingObjectBounds(object);
    const x = point.x * drawingCanvas.width;
    const y = point.y * drawingCanvas.height;
    return Math.abs(x - bounds.right) <= 12 && Math.abs(y - bounds.bottom) <= 12;
  }

  function beginObjectTransform(point) {
    const resizing = selectedDrawingObject && drawingStrokes.includes(selectedDrawingObject) && isOnResizeHandle(selectedDrawingObject, point);
    const object = resizing ? selectedDrawingObject : findDrawingObject(point);
    selectedDrawingObject = object;
    activeTransform = object ? {
      stroke: object,
      mode: resizing ? 'resize' : 'move',
      bounds: getDrawingObjectBounds(object),
      startPoint: point,
      beforePoints: copyDrawingPoints(object.points),
      beforeFontSize: object.fontSize || null,
      moved: false
    } : null;
    redrawCanvas();
  }

  function updateObjectTransform(point) {
    if (!activeTransform) return;
    const transform = activeTransform;
    const stroke = transform.stroke;
    transform.moved = true;
    if (transform.mode === 'move') {
      const dx = point.x - transform.startPoint.x;
      const dy = point.y - transform.startPoint.y;
      stroke.points = transform.beforePoints.map(item => ({
        x: Math.max(0, Math.min(1, item.x + dx)),
        y: Math.max(0, Math.min(1, item.y + dy))
      }));
    } else {
      const left = transform.bounds.left / drawingCanvas.width;
      const top = transform.bounds.top / drawingCanvas.height;
      const baseWidth = Math.max(8 / drawingCanvas.width, (transform.bounds.right - transform.bounds.left) / drawingCanvas.width);
      const baseHeight = Math.max(8 / drawingCanvas.height, (transform.bounds.bottom - transform.bounds.top) / drawingCanvas.height);
      const right = Math.max(left + 8 / drawingCanvas.width, Math.min(1, point.x));
      const bottom = Math.max(top + 8 / drawingCanvas.height, Math.min(1, point.y));
      const scaleX = (right - left) / baseWidth;
      const scaleY = (bottom - top) / baseHeight;
      stroke.points = transform.beforePoints.map(item => ({
        x: Math.max(0, Math.min(1, left + (item.x - left) * scaleX)),
        y: Math.max(0, Math.min(1, top + (item.y - top) * scaleY))
      }));
      if (stroke.tool === 'text') stroke.fontSize = Math.max(8, Math.min(96, transform.beforeFontSize * Math.max(scaleX, scaleY)));
    }
    redrawCanvas();
  }

  function finishObjectTransform() {
    if (!activeTransform) return false;
    const transform = activeTransform;
    activeTransform = null;
    const changed = transform.moved && (
      JSON.stringify(transform.beforePoints) !== JSON.stringify(transform.stroke.points) ||
      transform.beforeFontSize !== (transform.stroke.fontSize || null)
    );
    if (changed) {
      recordDrawingAction({
        type: 'transform',
        stroke: transform.stroke,
        beforePoints: transform.beforePoints,
        afterPoints: copyDrawingPoints(transform.stroke.points),
        beforeFontSize: transform.beforeFontSize,
        afterFontSize: transform.stroke.fontSize || null
      });
      scheduleDraftSave();
    }
    redrawCanvas();
    return true;
  }

  function deleteSelectedDrawingObject() {
    if (!selectedDrawingObject) return;
    const index = drawingStrokes.indexOf(selectedDrawingObject);
    if (index < 0) return;
    const stroke = drawingStrokes.splice(index, 1)[0];
    recordDrawingAction({ type: 'delete', stroke, index });
    selectedDrawingObject = null;
    redrawCanvas();
    scheduleDraftSave();
  }

  function resetDrawing() {
    drawingStrokes = [];
    drawingUndoActions = [];
    drawingRedoActions = [];
    activeStroke = null;
    activeTransform = null;
    selectedDrawingObject = null;
    eraserActive = false;
    fillShapes = false;
    activeDrawTool = 'pen';
    syncDrawingTools();
    redrawCanvas();
  }

  function canvasBlob() {
    redrawCanvas(false);
    return new Promise((resolve, reject) => drawingCanvas.toBlob(blob => {
      redrawCanvas(true);
      if (blob) resolve(blob);
      else reject(new Error('Kanvas tidak bisa diekspor. Coba gambar ulang.'));
    }, 'image/png'));
  }

  function setPostImagePreview(url, isObjectUrl = false) {
    if (postImagePreviewObjectUrl) URL.revokeObjectURL(postImagePreviewObjectUrl);
    postImagePreviewObjectUrl = isObjectUrl ? url : null;
    const preview = byId('postImagePreview');
    const image = byId('postImagePreviewImage');
    const removeButton = byId('removePostImage');
    if (!url) {
      image.removeAttribute('src');
      preview.hidden = true;
      removeButton.hidden = true;
      return;
    }
    image.src = url;
    preview.hidden = false;
    removeButton.hidden = false;
  }

  async function preparePostImage(file) {
    const supportedTypes = ['image/png', 'image/jpeg', 'image/webp'];
    if (!file || !supportedTypes.includes(file.type)) {
      throw new Error('Pilih foto dengan format PNG, JPG, atau WebP.');
    }
    if (file.size > 20 * 1024 * 1024) {
      throw new Error('Ukuran foto awal maksimal 20 MB.');
    }

    const sourceUrl = URL.createObjectURL(file);
    const image = new Image();
    try {
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error('Foto tidak dapat dibuka. Pilih file gambar lain.'));
        image.src = sourceUrl;
      });
      if (!image.naturalWidth || !image.naturalHeight) throw new Error('Dimensi foto tidak valid.');
      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d');
      if (!context) throw new Error('Foto tidak bisa diproses di browser ini.');

      let scale = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
      for (let attempt = 0; attempt < 8; attempt += 1) {
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('Foto tidak bisa diproses. Coba file gambar lain.');
        if (blob.size <= 4 * 1024 * 1024) return blob;
        scale *= 0.8;
      }
      throw new Error('Foto belum bisa diperkecil hingga batas 4 MB. Coba foto lain.');
    } finally {
      URL.revokeObjectURL(sourceUrl);
    }
  }

  function toast(message) {
    const el = byId('toast');
    el.textContent = message;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 3000);
  }

  function showModal(id) {
    byId(id).classList.add('show');
    document.body.style.overflow = 'hidden';
    const focusTarget = id === 'authBackdrop' ? 'authEmail' : id === 'postBackdrop' ? 'postTitle' : id === 'accountBackdrop' ? 'accountName' : null;
    if (focusTarget) setTimeout(() => byId(focusTarget)?.focus(), 70);
  }

  function hideModal(id) {
    byId(id).classList.remove('show');
    if (!document.querySelector('.modal-backdrop.show')) document.body.style.overflow = '';
  }

  function appIsInstalled() {
    return window.matchMedia?.('(display-mode: standalone)').matches || navigator.standalone === true;
  }

  function installButtonHTML() {
    if (appIsInstalled()) return '';
    return '<button type="button" class="button button-light install-button" id="installButton" aria-label="Pasang Ruang Imajinasi"><svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3v11m0 0 4-4m-4 4-4-4M5 17v3h14v-3" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg><span>Pasang</span></button>';
  }

  function bindInstallButton() {
    const button = byId('installButton');
    if (!button) return;
    button.onclick = async () => {
      if (!deferredInstallPrompt) {
        showModal('installBackdrop');
        return;
      }
      const promptEvent = deferredInstallPrompt;
      deferredInstallPrompt = null;
      try {
        await promptEvent.prompt();
        await promptEvent.userChoice;
      } catch {
        toast('Prompt pemasangan tidak tersedia. Lihat petunjuk pemasangan.');
        showModal('installBackdrop');
      }
    };
  }

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    deferredInstallPrompt = event;
  });
  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    toast('Ruang Imajinasi berhasil dipasang.');
    renderHeader();
  });

  function showAuth(mode = 'login') {
    setAuthMode(mode);
    showModal('authBackdrop');
  }

  function setAuthMode(mode) {
    authMode = mode;
    document.querySelectorAll('.auth-tab').forEach(tab => tab.classList.toggle('active', tab.dataset.authMode === mode));
    byId('nameField').hidden = mode === 'login';
    byId('authName').required = mode === 'register';
    byId('authPassword').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
    byId('authTitle').textContent = mode === 'login' ? 'Selamat datang kembali' : 'Temukan ruangmu';
    byId('authSubtitle').textContent = mode === 'login'
      ? 'Masuk untuk berbagi cerita dan ikut percakapan.'
      : 'Buat akun gratis dan mulai berbagi ide.';
    byId('authSubmit').textContent = mode === 'login' ? 'Masuk ke Ruang Imajinasi' : 'Buat akun & masuk';
    byId('authError').textContent = '';
  }

  function setSetupNotice(message = '') {
    const notice = byId('setupNotice');
    notice.hidden = !message;
    notice.textContent = message;
  }

  function friendlyError(error) {
    const message = String(error?.message || 'Terjadi kesalahan. Coba lagi.');
    if (/Invalid login credentials/i.test(message)) return 'Email atau kata sandi belum cocok.';
    if (/Email not confirmed/i.test(message)) return 'Verifikasi emailmu terlebih dahulu, lalu masuk kembali.';
    if (/notifications.*(does not exist|not found|schema cache)|schema cache.*notifications|could not find the table.*notifications/i.test(message)) return 'Skema notifikasi belum aktif. Jalankan versi terbaru supabase/schema.sql di SQL Editor proyek.';
    if (/relation .* does not exist|column .* does not exist|schema cache/i.test(message)) return 'Skema database belum terbaru. Jalankan versi terbaru supabase/schema.sql di SQL Editor proyek Supabase.';
    if (/bucket not found|storage.*policy|object.*permission/i.test(message)) return 'Penyimpanan ilustrasi belum siap. Jalankan versi terbaru supabase/schema.sql di SQL Editor.';
    if (/row-level security|permission denied/i.test(message)) return 'Akses ditolak oleh kebijakan database. Pastikan supabase/schema.sql sudah dijalankan.';
    return message;
  }

  function openAccountSettings() {
    const user = currentUser();
    if (!user) { showAuth('login'); return; }
    byId('accountName').value = user.name;
    byId('accountEmail').value = user.email || '';
    byId('accountNewPassword').value = '';
    byId('accountConfirmPassword').value = '';
    ['accountNameMessage', 'accountEmailMessage', 'accountPasswordMessage'].forEach(id => {
      byId(id).textContent = '';
      byId(id).classList.remove('error');
    });
    showModal('accountBackdrop');
  }

  function setAccountMessage(id, message, isError = false) {
    const element = byId(id);
    element.textContent = message;
    element.classList.toggle('error', isError);
  }

  function renderHeader() {
    const user = currentUser();
    const actions = byId('topActions');
    if (!user) {
      actions.innerHTML = '<button class="button button-quiet" id="loginButton">Masuk</button><button class="button button-primary" id="registerButton">Buat akun</button>' + installButtonHTML();
      byId('loginButton').onclick = () => showAuth('login');
      byId('registerButton').onclick = () => showAuth('register');
      bindInstallButton();
      byId('composeAvatar').innerHTML = avatarHTML(person('Kamu', 'guest'));
      return;
    }
    actions.innerHTML = `<div class="notification-wrap"><button class="icon-button" id="notificationButton" aria-label="Notifikasi" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" fill="none"><path d="M18 9a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9ZM10 21h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg><span class="notification-badge" id="notificationBadge" hidden></span></button><div class="notification-panel" id="notificationPanel" role="dialog" aria-label="Notifikasi" hidden></div></div>${installButtonHTML()}<button type="button" class="account-button" id="accountButton" aria-label="Pengaturan akun" title="Pengaturan akun">${avatarHTML(user, 'small')}<span class="account-name">${esc(user.name)}</span></button>`;
    bindNotificationUI();
    bindInstallButton();
    byId('accountButton').onclick = openAccountSettings;
    byId('composeAvatar').innerHTML = avatarHTML(user);
  }

  function timeAgo(value) {
    const time = typeof value === 'number' ? value : new Date(value).getTime();
    const minutes = Math.max(1, Math.floor((Date.now() - time) / 60000));
    if (minutes < 60) return `${minutes} mnt lalu`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours} jam lalu`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} hari lalu`;
    return new Intl.DateTimeFormat('id-ID', { day: 'numeric', month: 'short' }).format(time);
  }

  function notificationText(notification) {
    const actor = esc(notification.actorName || 'Anggota');
    const messages = {
      post_like: `${actor} menyukai post-mu.`,
      post_comment: `${actor} mengomentari post-mu.`,
      comment_reply: `${actor} membalas komentarmu.`,
      comment_like: `${actor} menyukai komentarmu.`
    };
    return messages[notification.type] || `${actor} berinteraksi dengan ceritamu.`;
  }

  function renderNotificationPanel() {
    const panel = byId('notificationPanel');
    if (!panel) return;
    const unreadCount = notifications.filter(item => !item.readAt).length;
    const rows = notifications.map(item => `<button type="button" class="notification-item ${item.readAt ? '' : 'unread'}" data-notification-id="${esc(item.id)}"><span class="notification-item-copy"><strong>${notificationText(item)}</strong><time>${timeAgo(item.createdAt)}</time></span><span class="notification-unread-mark" aria-hidden="true"></span></button>`).join('');
    panel.innerHTML = `<div class="notification-panel-head"><strong>Notifikasi</strong>${unreadCount ? '<button type="button" class="notification-read-all" data-notifications-read-all>Tandai semua dibaca</button>' : ''}</div>${notificationError ? `<p class="notification-empty notification-error">${esc(notificationError)}</p>` : rows || '<p class="notification-empty">Belum ada notifikasi. Komentar dan suka pada post-mu akan muncul di sini.</p>'}`;
    panel.hidden = !notificationOpen;
    const button = byId('notificationButton');
    if (button) button.setAttribute('aria-expanded', String(notificationOpen));
    const badge = byId('notificationBadge');
    if (badge) {
      badge.hidden = unreadCount === 0;
      badge.textContent = unreadCount > 9 ? '9+' : String(unreadCount);
      badge.setAttribute('aria-label', `${unreadCount} notifikasi belum dibaca`);
    }
  }

  function bindNotificationUI() {
    const button = byId('notificationButton');
    const panel = byId('notificationPanel');
    if (!button || !panel) return;
    button.onclick = async () => {
      notificationOpen = !notificationOpen;
      renderNotificationPanel();
      if (notificationOpen) await refreshNotifications();
    };
    panel.onclick = async event => {
      const readAll = event.target.closest('[data-notifications-read-all]');
      if (readAll) {
        const user = currentUser();
        if (!user) return;
        const { error } = await supabase.from('notifications').update({ read_at: new Date().toISOString() })
          .eq('user_id', user.id).is('read_at', null);
        if (error) { toast(friendlyError(error)); return; }
        await refreshNotifications();
        return;
      }
      const itemButton = event.target.closest('[data-notification-id]');
      if (!itemButton) return;
      const item = notifications.find(notification => notification.id === itemButton.dataset.notificationId);
      if (!item) return;
      const user = currentUser();
      if (user && !item.readAt) {
        const readAt = new Date().toISOString();
        const { error } = await supabase.from('notifications').update({ read_at: readAt })
          .eq('id', item.id).eq('user_id', user.id).is('read_at', null);
        if (error) toast(friendlyError(error));
        else item.readAt = readAt;
      }
      notificationOpen = false;
      const opensComments = ['post_comment', 'comment_reply', 'comment_like'].includes(item.type);
      if (opensComments) openCommentIds.add(item.postId);
      if (activeFilter !== 'all') {
        activeFilter = 'all';
        document.querySelectorAll('[data-filter]').forEach(el => el.classList.toggle('active', el.dataset.filter === 'all'));
      }
      await refreshPosts();
      renderNotificationPanel();
      const postCard = document.querySelector(`[data-post-id="${CSS.escape(item.postId)}"]`);
      if (postCard) {
        postCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
        postCard.classList.add('notification-highlight');
        setTimeout(() => postCard.classList.remove('notification-highlight'), 1800);
      } else toast('Post dari notifikasi ini sudah tidak tersedia.');
    };
    renderNotificationPanel();
  }

  async function refreshNotifications() {
    const user = currentUser();
    if (!supabase || !user) {
      notifications = [];
      notificationError = '';
      renderNotificationPanel();
      return;
    }
    const userId = user.id;
    const { data, error } = await supabase.from('notifications')
      .select('id,type,post_id,comment_id,actor_id,created_at,read_at')
      .eq('user_id', userId).order('created_at', { ascending: false }).limit(30);
    if (error) {
      notificationError = friendlyError(error);
      renderNotificationPanel();
      return;
    }
    const actorIds = [...new Set((data || []).map(item => item.actor_id))];
    let profiles = [];
    if (actorIds.length) {
      const profileResult = await supabase.from('profiles').select('id,display_name').in('id', actorIds);
      if (!profileResult.error) profiles = profileResult.data || [];
    }
    if (currentUser()?.id !== userId) return;
    const names = new Map(profiles.map(profile => [profile.id, profile.display_name]));
    notifications = (data || []).map(item => ({
      id: item.id, type: item.type, postId: item.post_id, commentId: item.comment_id,
      actorId: item.actor_id, actorName: names.get(item.actor_id) || 'Anggota',
      createdAt: item.created_at, readAt: item.read_at
    }));
    notificationError = '';
    renderNotificationPanel();
  }

  function subscribeToNotifications() {
    if (notificationChannel) {
      supabase.removeChannel(notificationChannel);
      notificationChannel = null;
    }
    const user = currentUser();
    if (!supabase || !user) return;
    notificationChannel = supabase.channel(`notifications:${user.id}`)
      .on('postgres_changes', {
        event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${user.id}`
      }, () => refreshNotifications())
      .subscribe();
  }

  function categoryClass(category) {
    return category === 'Pemikiran' ? 'green' : category === 'Seni' ? 'orange' : '';
  }

  function engagementScore(post) {
    return post.likedBy.length + post.comments.length + post.comments.reduce((total, comment) => total + comment.likedBy.length, 0);
  }

  function renderComment(comment, postId, user, depth = 0) {
    const liked = user && comment.likedBy.includes(user.id);
    const replies = comment.replies || [];
    const replyButton = depth === 0
      ? '<button type="button" class="comment-reply-button" data-action="reply" data-comment-id="' + esc(comment.id) + '" aria-label="Balas komentar dari ' + esc(comment.author) + '">Balas</button>'
      : '';
    const replyForm = user && openReplyCommentIds.has(comment.id)
      ? '<form class="comment-form reply-form" data-post-id="' + esc(postId) + '" data-parent-comment-id="' + esc(comment.id) + '">' +
        avatarHTML(user, 'tiny') +
        '<input class="comment-input" name="comment" id="reply-input-' + esc(comment.id) + '" placeholder="Balas komentar..." maxlength="500" required aria-label="Balas komentar kepada ' + esc(comment.author) + '" />' +
        '<button type="button" class="reply-cancel" data-action="cancel-reply" data-comment-id="' + esc(comment.id) + '">Batal</button>' +
        '<button type="submit" class="comment-submit" aria-label="Kirim balasan"><svg viewBox="0 0 24 24" fill="none"><path d="m21 3-7.4 18-3.4-7.2L3 10.4 21 3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10.2 13.8 15 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></form>'
      : '';
    return '<div class="comment ' + (depth ? 'comment-reply' : '') + '" data-comment-id="' + esc(comment.id) + '">' +
      avatarHTML(person(comment.author, comment.userId), 'tiny') +
      '<div class="comment-body"><div class="comment-top"><strong>' + esc(comment.author) + '</strong><time>' + timeAgo(comment.createdAt) + '</time></div>' +
      '<p>' + esc(comment.body) + '</p>' +
      '<div class="comment-controls"><button type="button" class="comment-like ' + (liked ? 'liked' : '') + '" data-action="comment-like" data-comment-id="' + esc(comment.id) + '" aria-pressed="' + Boolean(liked) + '">♡ ' + comment.likedBy.length + ' suka</button>' + replyButton + '</div>' +
      replyForm +
      (replies.length ? '<div class="comment-replies">' + replies.map(reply => renderComment(reply, postId, user, depth + 1)).join('') + '</div>' : '') +
      '</div></div>';
  }

  function bookmarkStorageKey(userId, kind) {
    return 'ri-' + kind + '-v1:' + userId;
  }

  function loadBookmarkData() {
    const user = currentUser();
    if (!user) {
      postBookmarks = [];
      bookmarkCollections = ['Favorit'];
      return;
    }
    try {
      const savedCollections = JSON.parse(localStorage.getItem(bookmarkStorageKey(user.id, 'collections')) || '["Favorit"]');
      const savedBookmarks = JSON.parse(localStorage.getItem(bookmarkStorageKey(user.id, 'bookmarks')) || '[]');
      bookmarkCollections = [...new Set((Array.isArray(savedCollections) ? savedCollections : ['Favorit'])
        .map(name => String(name).trim().slice(0, 32)).filter(Boolean))];
      if (!bookmarkCollections.length) bookmarkCollections = ['Favorit'];
      postBookmarks = (Array.isArray(savedBookmarks) ? savedBookmarks : [])
        .filter(item => item && typeof item.postId === 'string' && typeof item.collection === 'string')
        .map(item => ({ postId: item.postId, collection: String(item.collection).trim().slice(0, 32) }))
        .filter(item => item.collection);
      postBookmarks.forEach(item => {
        if (!bookmarkCollections.includes(item.collection)) bookmarkCollections.push(item.collection);
      });
    } catch {
      bookmarkCollections = ['Favorit'];
      postBookmarks = [];
    }
  }

  function persistBookmarkData() {
    const user = currentUser();
    if (!user) return false;
    try {
      localStorage.setItem(bookmarkStorageKey(user.id, 'collections'), JSON.stringify(bookmarkCollections));
      localStorage.setItem(bookmarkStorageKey(user.id, 'bookmarks'), JSON.stringify(postBookmarks));
      return true;
    } catch {
      toast('Bookmark tidak bisa disimpan di penyimpanan browser ini.');
      return false;
    }
  }

  function isPostBookmarked(postId) {
    return postBookmarks.some(item => item.postId === postId);
  }

  function updateBookmarkCollectionOptions(preferred = '') {
    const select = byId('bookmarkCollectionSelect');
    const names = bookmarkCollections.length ? bookmarkCollections : ['Favorit'];
    select.innerHTML = names.map(name => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
    select.value = names.includes(preferred) ? preferred : names[0];
    byId('deleteBookmarkCollectionButton').disabled = names.length < 2;
    updateBookmarkRemoveButton();
  }

  function updateBookmarkRemoveButton() {
    const collection = byId('bookmarkCollectionSelect').value;
    const saved = bookmarkPostId && postBookmarks.some(item => item.postId === bookmarkPostId && item.collection === collection);
    byId('removeBookmarkButton').hidden = !saved;
  }

  function openBookmarkManager(postId = null) {
    if (!requireLogin('mengelola bookmark')) return;
    bookmarkPostId = postId;
    const post = postId ? posts.find(item => item.id === postId) : null;
    byId('bookmarkModalTitle').textContent = post ? 'Simpan cerita' : 'Kelola koleksi';
    byId('bookmarkTargetTitle').textContent = post ? post.title : 'Buat koleksi atau hapus koleksi yang tidak dipakai.';
    byId('bookmarkTarget').hidden = !post;
    byId('bookmarkSaveButton').hidden = !post;
    byId('bookmarkError').textContent = '';
    const preferred = postBookmarks.find(item => item.postId === postId)?.collection || '';
    updateBookmarkCollectionOptions(preferred);
    showModal('bookmarkBackdrop');
  }

  function draftStorageKey(userId) {
    return 'ri-story-draft-v1:' + userId;
  }

  function readComposerDraft() {
    const user = currentUser();
    if (!user) return null;
    try {
      const value = localStorage.getItem(draftStorageKey(user.id));
      if (!value) return null;
      const draft = JSON.parse(value);
      return draft && typeof draft === 'object' ? draft : null;
    } catch {
      return null;
    }
  }

  function updateDraftButton() {
    const button = byId('resumeDraftButton');
    if (button) button.hidden = !readComposerDraft();
  }

  function saveComposerDraft() {
    const user = currentUser();
    if (!user || editingPostId) return false;
    const draft = {
      title: byId('postTitle').value,
      body: byId('postBody').value,
      category: byId('postCategory').value,
      tags: byId('postTags').value,
      drawingStrokes,
      activeDrawTool,
      fillShapes,
      drawingColor,
      drawSize: byId('drawSize').value,
      drawText: byId('drawTextValue').value,
      drawTextSize: byId('drawTextSize').value,
      updatedAt: Date.now()
    };
    if (!draft.title.trim() && !draft.body.trim() && !draft.tags.trim() && !drawingStrokes.length) return false;
    try {
      localStorage.setItem(draftStorageKey(user.id), JSON.stringify(draft));
      updateDraftButton();
      return true;
    } catch {
      toast('Draf tidak bisa disimpan. Ruang penyimpanan browser mungkin penuh.');
      return false;
    }
  }

  function scheduleDraftSave() {
    if (!currentUser() || editingPostId) return;
    clearTimeout(draftSaveTimer);
    draftSaveTimer = setTimeout(saveComposerDraft, 500);
  }

  function clearComposerDraft() {
    const user = currentUser();
    if (!user) return;
    try { localStorage.removeItem(draftStorageKey(user.id)); } catch {}
    updateDraftButton();
  }

  function renderPost(post) {
    const user = currentUser();
    const liked = user && post.likedBy.includes(user.id);
    const comments = post.comments;
    const author = person(post.author, post.userId);
    const bookmarked = isPostBookmarked(post.id);
    return `<article class="post-card" data-post-id="${esc(post.id)}">
      <div class="post-head">${avatarHTML(author)}<div class="post-author"><div class="author-name">${esc(post.author)}</div><div class="author-meta">Anggota Ruang Imajinasi<span class="separator">·</span>${timeAgo(post.createdAt)}</div></div>${user?.id === post.userId ? `<div class="post-owner-actions"><button type="button" data-action="edit">Edit</button><button type="button" class="danger" data-action="delete">Hapus</button></div>` : ''}</div>
      <div class="post-content"><span class="post-category ${categoryClass(post.category)}">${esc(post.category)}</span><h3>${esc(post.title)}</h3><p>${esc(post.body)}</p></div>
      ${post.illustrationUrl ? `<img class="post-illustration" src="${esc(post.illustrationUrl)}" alt="Gambar untuk ${esc(post.title)}" loading="lazy" />` : ''}
      ${post.tags.length ? `<div class="post-tags">${post.tags.map(tag => `<span class="tag">#${esc(tag)}</span>`).join('')}</div>` : ''}
      <div class="post-actions">
        <button class="post-action ${liked ? 'liked' : ''}" data-action="like" aria-label="Sukai post"><svg viewBox="0 0 24 24" fill="${liked ? 'currentColor' : 'none'}"><path d="M20.8 8.8c0 4.2-8.8 10-8.8 10s-8.8-5.8-8.8-10A4.8 4.8 0 0 1 12 6.1a4.8 4.8 0 0 1 8.8 2.7Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>${post.likedBy.length} suka</button>
        <button type="button" class="post-action comments" data-action="comments" aria-controls="comments-${esc(post.id)}" aria-expanded="${openCommentIds.has(post.id)}"><svg viewBox="0 0 24 24" fill="none"><path d="M20 11.5a7.5 7.5 0 0 1-7.5 7.5H5l-1 2v-5.5a7.5 7.5 0 1 1 16-4Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>${comments.length} komentar</button>
        <button type="button" class="post-action ${bookmarked ? 'liked' : ''}" data-action="bookmark" aria-pressed="${Boolean(bookmarked)}">${bookmarked ? '★ Tersimpan' : '☆ Simpan'}</button>
        <button class="post-action" data-action="share"><svg viewBox="0 0 24 24" fill="none"><path d="M12 15V3m0 0L8 7m4-4 4 4M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>Bagikan</button>
      </div>
      <div class="comments-panel ${openCommentIds.has(post.id) ? 'open' : ''}" id="comments-${esc(post.id)}">
        <div class="comment-list">${comments.filter(comment => !comment.parentCommentId).map(comment => renderComment(comment, post.id, user)).join('') || '<div style="font-size:11px;color:#9a9f97">Belum ada komentar. Mulai percakapannya, yuk.</div>'}</div>
        ${user ? `<form class="comment-form" data-post-id="${esc(post.id)}">${avatarHTML(user, 'tiny')}<input class="comment-input" name="comment" placeholder="Tulis komentar yang baik..." maxlength="500" required aria-label="Tulis komentar"/><button type="submit" class="comment-submit" aria-label="Kirim komentar"><svg viewBox="0 0 24 24" fill="none"><path d="m21 3-7.4 18-3.4-7.2L3 10.4 21 3Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M10.2 13.8 15 9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg></button></form>` : '<p class="comment-gate"><button data-login-comment>Masuk</button> untuk menulis komentar.</p>'}
      </div>
    </article>`;
  }

  function render() {
    renderHeader();
    updateDraftButton();
    const savedPostIds = new Set(postBookmarks.map(item => item.postId));
    const filtered = posts.filter(post =>
      (activeFilter === 'all' || (activeFilter === 'saved' ? savedPostIds.has(post.id) : post.category === activeFilter)) &&
      (!searchQuery || `${post.author} ${post.title} ${post.body} ${post.tags.join(' ')}`.toLowerCase().includes(searchQuery))
    );
    const sorted = [...filtered].sort((a, b) => {
      if (byId('sortSelect').value === 'popular') {
        const byEngagement = engagementScore(b) - engagementScore(a);
        if (byEngagement) return byEngagement;
      }
      return new Date(b.createdAt) - new Date(a.createdAt);
    });
    byId('feedHeading').textContent = activeFilter === 'all' ? 'Cerita dari ruang ini' : activeFilter === 'saved' ? 'Cerita tersimpan' : `Ruang ${activeFilter}`;
    byId('feed').innerHTML = sorted.length ? sorted.map(renderPost).join('') : `<div class="empty-state"><div class="empty-icon"><svg viewBox="0 0 24 24" fill="none"><path d="M12 3.5c1.4 4.3 3 6.1 8.5 8.5-5.5 2.3-7.1 4.1-8.5 8.5-1.4-4.4-3-6.2-8.5-8.5 5.5-2.4 7.1-4.2 8.5-8.5Z" stroke="currentColor" stroke-width="1.5"/></svg></div><strong>${searchQuery ? 'Belum ada cerita yang cocok' : 'Ruang ini masih menunggu ceritamu'}</strong><p>${searchQuery ? 'Coba kata kunci lain untuk menemukan inspirasi.' : 'Jadilah yang pertama membagikan sesuatu di sini.'}</p></div>`;
    bindPostActions();
  }

  async function refreshPosts() {
    if (!supabase) return;
    const { data: postRows, error: postError } = await supabase
      .from('posts')
      .select('id,user_id,title,body,category,tags,illustration_url,created_at')
      .order('created_at', { ascending: false });
    if (postError) {
      setSetupNotice(`Belum bisa memuat post: ${friendlyError(postError)}`);
      posts = [];
      render();
      return;
    }
    const postIds = postRows.map(post => post.id);
    if (!postIds.length) {
      posts = [];
      setSetupNotice('');
      render();
      return;
    }
    const userIds = [...new Set(postRows.map(post => post.user_id))];
    const [profileResult, commentResult, likeResult] = await Promise.all([
      supabase.from('profiles').select('id,display_name').in('id', userIds),
      supabase.from('comments').select('id,post_id,parent_comment_id,user_id,body,created_at').in('post_id', postIds).order('created_at', { ascending: true }),
      supabase.from('post_likes').select('post_id,user_id').in('post_id', postIds)
    ]);
    const failed = [profileResult, commentResult, likeResult].find(result => result.error);
    if (failed) {
      setSetupNotice(`Belum bisa memuat detail cerita: ${friendlyError(failed.error)}`);
      posts = [];
      render();
      return;
    }
    const commentRows = commentResult.data || [];
    let commentLikeRows = [];
    const commentIds = commentRows.map(comment => comment.id);
    if (commentIds.length) {
      const commentLikeResult = await supabase.from('comment_likes').select('comment_id,user_id').in('comment_id', commentIds);
      if (commentLikeResult.error) {
        setSetupNotice(`Belum bisa memuat interaksi komentar: ${friendlyError(commentLikeResult.error)}`);
        posts = [];
        render();
        return;
      }
      commentLikeRows = commentLikeResult.data || [];
    }
    const likesByComment = new Map();
    for (const like of commentLikeRows) {
      if (!likesByComment.has(like.comment_id)) likesByComment.set(like.comment_id, []);
      likesByComment.get(like.comment_id).push(like.user_id);
    }
    const commentUserIds = [...new Set(commentRows.map(comment => comment.user_id))];
    const extraIds = commentUserIds.filter(id => !userIds.includes(id));
    let commentProfiles = [];
    if (extraIds.length) {
      const extraResult = await supabase.from('profiles').select('id,display_name').in('id', extraIds);
      if (extraResult.error) {
        setSetupNotice(`Belum bisa memuat profil komentar: ${friendlyError(extraResult.error)}`);
        posts = [];
        render();
        return;
      }
      commentProfiles = extraResult.data || [];
    }
    const profiles = new Map([...(profileResult.data || []), ...commentProfiles].map(profile => [profile.id, profile.display_name]));
    const commentsByPost = new Map();
    const commentsById = new Map();
    for (const comment of commentRows) {
      const item = {
        id: comment.id, postId: comment.post_id, parentCommentId: comment.parent_comment_id,
        userId: comment.user_id, author: profiles.get(comment.user_id) || 'Anggota',
        body: comment.body, createdAt: comment.created_at, likedBy: likesByComment.get(comment.id) || [], replies: []
      };
      commentsById.set(item.id, item);
      if (!commentsByPost.has(comment.post_id)) commentsByPost.set(comment.post_id, []);
      commentsByPost.get(comment.post_id).push(item);
    }
    for (const comments of commentsByPost.values()) {
      for (const comment of comments) {
        if (!comment.parentCommentId) continue;
        const parent = commentsById.get(comment.parentCommentId);
        if (parent && parent.postId === comment.postId) parent.replies.push(comment);
        else comment.parentCommentId = null;
      }
    }
    const likesByPost = new Map();
    for (const like of likeResult.data || []) {
      if (!likesByPost.has(like.post_id)) likesByPost.set(like.post_id, []);
      likesByPost.get(like.post_id).push(like.user_id);
    }
    posts = postRows.map(post => ({
      id: post.id, userId: post.user_id, author: profiles.get(post.user_id) || 'Anggota',
      title: post.title, body: post.body, category: post.category,
      tags: post.tags || [], illustrationUrl: post.illustration_url, createdAt: post.created_at,
      comments: commentsByPost.get(post.id) || [], likedBy: likesByPost.get(post.id) || []
    }));
    setSetupNotice('');
    render();
  }

  function requireLogin(action) {
    if (!supabase) {
      setSetupNotice('Tambahkan URL dan publishable key Supabase yang valid di supabase-config.js untuk mengaktifkan akun.');
      toast('Koneksi Supabase belum disiapkan.');
      return false;
    }
    if (currentUser()) return true;
    showAuth('login');
    toast(`Masuk atau buat akun untuk ${action}.`);
    return false;
  }

  async function bindPostActions() {
    document.querySelectorAll('.post-card').forEach(card => {
      const postId = card.dataset.postId;
      const bookmarkButton = card.querySelector('[data-action="bookmark"]');
      if (bookmarkButton) bookmarkButton.onclick = () => openBookmarkManager(postId);
      card.querySelector('[data-action="like"]').onclick = async () => {
        if (!requireLogin('menyukai post')) return;
        const user = currentUser();
        const liked = posts.find(post => post.id === postId)?.likedBy.includes(user.id);
        const result = liked
          ? await supabase.from('post_likes').delete().eq('post_id', postId).eq('user_id', user.id)
          : await supabase.from('post_likes').insert({ post_id: postId, user_id: user.id });
        if (result.error) toast(friendlyError(result.error));
        else await refreshPosts();
      };
      card.querySelectorAll('[data-action="comment-like"]').forEach(button => {
        button.onclick = async () => {
          if (!requireLogin('menyukai komentar')) return;
          const user = currentUser();
          const commentId = button.dataset.commentId;
          const comment = posts.flatMap(post => post.comments).find(item => item.id === commentId);
          if (!comment) return;
          const liked = comment.likedBy.includes(user.id);
          const result = liked
            ? await supabase.from('comment_likes').delete().eq('comment_id', commentId).eq('user_id', user.id)
            : await supabase.from('comment_likes').insert({ comment_id: commentId, user_id: user.id });
          if (result.error) toast(friendlyError(result.error));
          else await refreshPosts();
        };
      });
      const editButton = card.querySelector('[data-action="edit"]');
      if (editButton) editButton.onclick = () => {
        const user = currentUser();
        const post = posts.find(item => item.id === postId);
        if (user && post?.userId === user.id) openComposer(post);
      };
      const deleteButton = card.querySelector('[data-action="delete"]');
      if (deleteButton) deleteButton.onclick = async () => {
        const user = currentUser();
        const post = posts.find(item => item.id === postId);
        if (!user || !post || post.userId !== user.id) return;
        if (!window.confirm(`Hapus post “${post.title}”? Tindakan ini tidak bisa dibatalkan.`)) return;
        const { data, error } = await supabase.from('posts')
          .delete()
          .eq('id', postId)
          .eq('user_id', user.id)
          .select('id')
          .maybeSingle();
        if (error) { toast(friendlyError(error)); return; }
        if (!data) { toast('Post sudah tidak tersedia atau bukan milik akunmu.'); await refreshPosts(); return; }
        const illustrationPath = illustrationStoragePath(post.illustrationUrl);
        let cleanupFailed = false;
        if (illustrationPath) {
          try {
            const { error: storageError } = await supabase.storage.from(illustrationBucket).remove([illustrationPath]);
            cleanupFailed = Boolean(storageError);
          } catch { cleanupFailed = true; }
        }
        openCommentIds.delete(postId);
        openReplyCommentIds.clear();
        await refreshPosts();
        toast(cleanupFailed ? 'Post terhapus, tetapi ilustrasinya belum berhasil dihapus.' : 'Post berhasil dihapus.');
      };
      card.querySelectorAll('[data-action="reply"]').forEach(button => {
        button.onclick = () => {
          if (!requireLogin('membalas komentar')) return;
          const commentId = button.dataset.commentId;
          const wasOpen = openReplyCommentIds.has(commentId);
          openCommentIds.add(postId);
          openReplyCommentIds.clear();
          if (!wasOpen) openReplyCommentIds.add(commentId);
          render();
          document.getElementById('reply-input-' + commentId)?.focus();
        };
      });
      card.querySelectorAll('[data-action="cancel-reply"]').forEach(button => {
        button.onclick = () => {
          openReplyCommentIds.delete(button.dataset.commentId);
          render();
        };
      });
      card.querySelector('[data-action="share"]').onclick = async () => {
        const url = `${location.href.split('#')[0]}#post-${encodeURIComponent(postId)}`;
        try { await navigator.clipboard.writeText(url); toast('Tautan post disalin.'); }
        catch { toast('Salin tautan dari bilah alamat untuk membagikan post ini.'); }
      };
      const gate = card.querySelector('[data-login-comment]');
      if (gate) gate.onclick = () => showAuth('login');
    });
  }

  byId('feed').addEventListener('submit', async event => {
    const form = event.target.closest('.comment-form');
    if (!form) return;
    event.preventDefault();
    if (!requireLogin('berkomentar')) return;
    const body = form.elements.comment.value.trim();
    if (!body) { form.elements.comment.focus(); return; }
    const postId = form.dataset.postId;
    const parentCommentId = form.dataset.parentCommentId;
    const submitButton = form.querySelector('[type="submit"]');
    const commentData = { post_id: postId, user_id: currentUser().id, body };
    if (parentCommentId) commentData.parent_comment_id = parentCommentId;
    if (submitButton) {
      submitButton.disabled = true;
      submitButton.setAttribute('aria-busy', 'true');
    }
    try {
      const { error } = await supabase.from('comments').insert(commentData);
      if (error) throw error;
      if (parentCommentId) openReplyCommentIds.delete(parentCommentId);
      openCommentIds.add(postId);
      await refreshPosts();
    } catch (error) {
      toast(`Komentar gagal dikirim: ${friendlyError(error)}`);
    } finally {
      if (submitButton?.isConnected) {
        submitButton.disabled = false;
        submitButton.removeAttribute('aria-busy');
      }
    }
  });

  byId('feed').addEventListener('click', event => {
    const toggle = event.target.closest('[data-action="comments"]');
    if (!toggle) return;
    event.preventDefault();
    const card = toggle.closest('.post-card');
    const panel = card?.querySelector('.comments-panel');
    if (!panel) return;
    const willOpen = !panel.classList.contains('open');
    panel.classList.toggle('open', willOpen);
    toggle.setAttribute('aria-expanded', String(willOpen));
    const postId = card.dataset.postId;
    if (willOpen) openCommentIds.add(postId);
    else openCommentIds.delete(postId);
  });

  function setFilter(filter) {
    if (filter === 'saved' && !requireLogin('melihat cerita tersimpan')) return;
    activeFilter = filter;
    document.querySelectorAll('[data-filter]').forEach(el => el.classList.toggle('active', el.dataset.filter === filter));
    render();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  document.querySelectorAll('[data-filter]').forEach(el => el.addEventListener('click', () => setFilter(el.dataset.filter)));
  byId('manageCollectionsButton').onclick = () => openBookmarkManager();
  byId('bookmarkCollectionSelect').addEventListener('change', updateBookmarkRemoveButton);
  byId('createBookmarkCollectionButton').onclick = () => {
    const input = byId('newBookmarkCollectionInput');
    const name = input.value.trim().slice(0, 32);
    if (!name) { byId('bookmarkError').textContent = 'Tulis nama koleksi terlebih dahulu.'; return; }
    const existing = bookmarkCollections.find(item => item.toLocaleLowerCase() === name.toLocaleLowerCase());
    if (existing) {
      updateBookmarkCollectionOptions(existing);
      byId('bookmarkError').textContent = 'Nama koleksi itu sudah ada.';
      return;
    }
    bookmarkCollections.push(name);
    if (!persistBookmarkData()) return;
    input.value = '';
    byId('bookmarkError').textContent = '';
    updateBookmarkCollectionOptions(name);
    render();
  };
  byId('bookmarkSaveButton').onclick = () => {
    if (!bookmarkPostId) return;
    const collection = byId('bookmarkCollectionSelect').value;
    if (!postBookmarks.some(item => item.postId === bookmarkPostId && item.collection === collection)) {
      postBookmarks.push({ postId: bookmarkPostId, collection });
      if (!persistBookmarkData()) return;
    }
    hideModal('bookmarkBackdrop');
    render();
    toast('Cerita ditambahkan ke koleksi.');
  };
  byId('removeBookmarkButton').onclick = () => {
    if (!bookmarkPostId) return;
    const collection = byId('bookmarkCollectionSelect').value;
    postBookmarks = postBookmarks.filter(item => item.postId !== bookmarkPostId || item.collection !== collection);
    if (!persistBookmarkData()) return;
    updateBookmarkRemoveButton();
    render();
    toast('Cerita dihapus dari koleksi.');
  };
  byId('deleteBookmarkCollectionButton').onclick = () => {
    const collection = byId('bookmarkCollectionSelect').value;
    if (!collection || bookmarkCollections.length < 2) return;
    if (!window.confirm(`Hapus koleksi “${collection}” dan cerita yang tersimpan di dalamnya?`)) return;
    bookmarkCollections = bookmarkCollections.filter(item => item !== collection);
    postBookmarks = postBookmarks.filter(item => item.collection !== collection);
    if (!persistBookmarkData()) return;
    updateBookmarkCollectionOptions();
    render();
  };
  document.querySelectorAll('[data-close]').forEach(el => el.addEventListener('click', () => hideModal(el.dataset.close)));
  document.querySelectorAll('.modal-backdrop').forEach(backdrop => backdrop.addEventListener('click', event => {
    if (event.target === backdrop) hideModal(backdrop.id);
  }));
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') document.querySelectorAll('.modal-backdrop.show').forEach(el => hideModal(el.id));
    const tagName = event.target?.tagName?.toLowerCase();
    if ((event.key === 'Delete' || event.key === 'Backspace') && byId('postBackdrop').classList.contains('show') && activeDrawTool === 'select' && !['input', 'textarea', 'select'].includes(tagName) && selectedDrawingObject) {
      event.preventDefault();
      deleteSelectedDrawingObject();
    }
  });
  document.addEventListener('click', event => {
    if (event.target.closest('.notification-wrap')) return;
    if (!notificationOpen) return;
    notificationOpen = false;
    renderNotificationPanel();
  });
  document.querySelectorAll('[data-auth-mode]').forEach(button => button.onclick = () => setAuthMode(button.dataset.authMode));

  byId('authForm').onsubmit = async event => {
    event.preventDefault();
    const errorEl = byId('authError');
    const submit = byId('authSubmit');
    const email = byId('authEmail').value.trim().toLowerCase();
    const password = byId('authPassword').value;
    const name = byId('authName').value.trim();
    if (!supabase) { errorEl.textContent = 'Koneksi Supabase belum dikonfigurasi.'; return; }
    if (authMode === 'register' && name.length < 2) { errorEl.textContent = 'Nama minimal 2 karakter.'; return; }
    submit.disabled = true;
    errorEl.textContent = '';
    try {
      if (authMode === 'register') {
        const { data, error } = await supabase.auth.signUp({
          email, password, options: { data: { display_name: name } }
        });
        if (error) throw error;
        hideModal('authBackdrop');
        if (data.session) toast(`Selamat datang, ${name}!`);
        else toast('Akun dibuat. Periksa email untuk verifikasi, lalu masuk.');
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) throw error;
        hideModal('authBackdrop');
        toast('Kamu berhasil masuk. Selamat datang kembali!');
      }
    } catch (error) { errorEl.textContent = friendlyError(error); }
    finally { submit.disabled = false; }
  };

  byId('accountNameForm').onsubmit = async event => {
    event.preventDefault();
    const user = currentUser();
    if (!user || !supabase) return;
    const name = byId('accountName').value.trim();
    const submit = event.currentTarget.querySelector('[type="submit"]');
    setAccountMessage('accountNameMessage', '');
    if (name.length < 2 || name.length > 32) {
      setAccountMessage('accountNameMessage', 'Nama harus berisi 2 sampai 32 karakter.', true);
      return;
    }
    if (name === user.name) {
      setAccountMessage('accountNameMessage', 'Nama ini sudah digunakan di profilmu.');
      return;
    }
    submit.disabled = true;
    try {
      const { data: profile, error: profileError } = await supabase.from('profiles')
        .update({ display_name: name }).eq('id', user.id).select('id').maybeSingle();
      if (profileError) throw profileError;
      if (!profile) throw new Error('Profil tidak ditemukan. Coba masuk kembali.');

      const { data, error } = await supabase.auth.updateUser({ data: { display_name: name } });
      if (error) {
        const { error: rollbackError } = await supabase.from('profiles')
          .update({ display_name: user.name }).eq('id', user.id);
        if (rollbackError) throw new Error(`${friendlyError(error)} Nama profil database sudah berubah, tetapi nama akun belum tersinkron.`);
        throw error;
      }
      authUser = data?.user || authUser;
      renderHeader();
      await refreshPosts();
      setAccountMessage('accountNameMessage', 'Nama profil berhasil diperbarui.');
      toast('Nama profil berhasil diperbarui.');
    } catch (error) {
      setAccountMessage('accountNameMessage', friendlyError(error), true);
    } finally {
      submit.disabled = false;
    }
  };

  byId('accountEmailForm').onsubmit = async event => {
    event.preventDefault();
    const user = currentUser();
    if (!user || !supabase) return;
    const email = byId('accountEmail').value.trim().toLowerCase();
    const submit = event.currentTarget.querySelector('[type="submit"]');
    setAccountMessage('accountEmailMessage', '');
    if (email === String(user.email || '').toLowerCase()) {
      setAccountMessage('accountEmailMessage', 'Email ini sudah terhubung dengan akunmu.');
      return;
    }
    submit.disabled = true;
    try {
      const { data, error } = await supabase.auth.updateUser({ email });
      if (error) throw error;
      authUser = data?.user || authUser;
      setAccountMessage('accountEmailMessage', `Permintaan perubahan dikirim. Periksa ${email} dan ${user.email} untuk tautan konfirmasi jika diminta oleh Supabase.`);
      renderHeader();
    } catch (error) {
      setAccountMessage('accountEmailMessage', friendlyError(error), true);
    } finally {
      submit.disabled = false;
    }
  };

  byId('accountPasswordForm').onsubmit = async event => {
    event.preventDefault();
    const user = currentUser();
    if (!user || !supabase) return;
    const password = byId('accountNewPassword').value;
    const confirmation = byId('accountConfirmPassword').value;
    const submit = event.currentTarget.querySelector('[type="submit"]');
    setAccountMessage('accountPasswordMessage', '');
    if (password.length < 6) {
      setAccountMessage('accountPasswordMessage', 'Kata sandi baru minimal 6 karakter.', true);
      return;
    }
    if (password !== confirmation) {
      setAccountMessage('accountPasswordMessage', 'Konfirmasi kata sandi belum sama.', true);
      return;
    }
    submit.disabled = true;
    try {
      const { error } = await supabase.auth.updateUser({ password });
      if (error) throw error;
      byId('accountNewPassword').value = '';
      byId('accountConfirmPassword').value = '';
      setAccountMessage('accountPasswordMessage', 'Kata sandi berhasil diperbarui.');
      toast('Kata sandi berhasil diperbarui.');
    } catch (error) {
      setAccountMessage('accountPasswordMessage', friendlyError(error), true);
    } finally {
      submit.disabled = false;
    }
  };

  byId('accountSignOut').onclick = async () => {
    const button = byId('accountSignOut');
    button.disabled = true;
    const { error } = await supabase.auth.signOut();
    button.disabled = false;
    if (error) toast(friendlyError(error));
    else {
      hideModal('accountBackdrop');
      toast('Kamu sudah keluar. Sampai jumpa lagi!');
    }
  };

  function openComposer(post = null, resumeDraft = false) {
    if (!requireLogin(post ? 'mengubah post' : 'membuat post')) return;
    const draft = !post && (resumeDraft || readComposerDraft()) ? readComposerDraft() : null;
    editingPostId = post?.id || null;
    byId('postForm').reset();
    originalComposerIllustrationUrl = post?.illustrationUrl || null;
    removeComposerIllustration = false;
    byId('postImage').value = '';
    setPostImagePreview(originalComposerIllustrationUrl);
    byId('removePostImage').textContent = 'Hapus foto';
    byId('drawField').hidden = Boolean(post);
    byId('drawDisclosure').open = Boolean(draft?.drawingStrokes?.length);
    resetDrawing();
    if (draft) {
      byId('postTitle').value = String(draft.title || '');
      byId('postBody').value = String(draft.body || '');
      byId('postCategory').value = ['Cerita', 'Pemikiran', 'Seni'].includes(draft.category) ? draft.category : 'Cerita';
      byId('postTags').value = String(draft.tags || '');
      drawingStrokes = Array.isArray(draft.drawingStrokes)
        ? draft.drawingStrokes.filter(stroke => stroke && Array.isArray(stroke.points) && stroke.points.length)
        : [];
      const tools = ['pen', 'line', 'arrow', 'rectangle', 'ellipse', 'triangle', 'select', 'text'];
      activeDrawTool = tools.includes(draft.activeDrawTool) ? draft.activeDrawTool : 'pen';
      fillShapes = Boolean(draft.fillShapes);
      drawingColor = /^#[0-9a-f]{6}$/i.test(draft.drawingColor || '') ? draft.drawingColor : '#315e46';
      byId('drawSize').value = ['3', '7', '14'].includes(String(draft.drawSize)) ? String(draft.drawSize) : '7';
      byId('drawTextValue').value = String(draft.drawText || '');
      byId('drawTextSize').value = ['16', '24', '36', '48'].includes(String(draft.drawTextSize)) ? String(draft.drawTextSize) : '24';
      document.querySelectorAll('[data-draw-color]').forEach(button => button.classList.toggle('selected', button.dataset.drawColor === drawingColor));
      drawingUndoActions = [];
      drawingRedoActions = [];
      selectedDrawingObject = null;
    }
    syncDrawingTools();
    redrawCanvas();
    byId('postError').textContent = '';
    byId('postModalTitle').textContent = post ? 'Edit post' : 'Bagikan isi pikiranmu';
    byId('postModalSubtitle').textContent = post
      ? 'Perbarui cerita atau foto yang sudah kamu bagikan.'
      : draft ? 'Draf terakhirmu sudah dipulihkan. Foto pilihan perlu ditambahkan lagi.' : 'Tulisanmu mungkin jadi awal percakapan yang berarti.';
    byId('saveDraftButton').hidden = Boolean(post);
    byId('postForm').querySelector('[type="submit"]').textContent = post ? 'Simpan perubahan' : 'Terbitkan cerita';
    if (post) {
      byId('postTitle').value = post.title;
      byId('postBody').value = post.body;
      byId('postCategory').value = post.category;
      byId('postTags').value = post.tags.join(', ');
    }
    byId('charCount').textContent = `${byId('postBody').value.length} / 1600`;
    showModal('postBackdrop');
  }
  byId('composeTrigger').onclick = () => openComposer();
  byId('promptButton').onclick = () => openComposer();
  byId('mobileCompose').onclick = () => openComposer();
  byId('resumeDraftButton').onclick = () => openComposer(null, true);
  byId('saveDraftButton').onclick = () => {
    if (saveComposerDraft()) {
      hideModal('postBackdrop');
      toast('Draf tersimpan di browser ini.');
    } else {
      byId('postError').textContent = 'Tambahkan judul, cerita, topik, atau ilustrasi sebelum menyimpan draf.';
    }
  };
  byId('postImage').addEventListener('change', event => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type) || file.size > 20 * 1024 * 1024) {
      input.value = '';
      setPostImagePreview(removeComposerIllustration ? null : originalComposerIllustrationUrl);
      byId('removePostImage').textContent = removeComposerIllustration ? 'Pulihkan foto' : 'Hapus foto';
      byId('postError').textContent = 'Pilih PNG, JPG, atau WebP berukuran maksimal 20 MB.';
      return;
    }
    removeComposerIllustration = false;
    drawingStrokes = [];
    drawingUndoActions = [];
    drawingRedoActions = [];
    selectedDrawingObject = null;
    redrawCanvas();
    setPostImagePreview(URL.createObjectURL(file), true);
    byId('removePostImage').textContent = 'Batalkan foto baru';
    byId('postError').textContent = '';
  });
  byId('removePostImage').addEventListener('click', () => {
    const input = byId('postImage');
    if (input.files?.length) {
      input.value = '';
      setPostImagePreview(removeComposerIllustration ? null : originalComposerIllustrationUrl);
      byId('removePostImage').textContent = removeComposerIllustration ? 'Pulihkan foto' : 'Hapus foto';
      return;
    }
    if (!originalComposerIllustrationUrl) return;
    removeComposerIllustration = !removeComposerIllustration;
    setPostImagePreview(removeComposerIllustration ? null : originalComposerIllustrationUrl);
    byId('removePostImage').textContent = removeComposerIllustration ? 'Pulihkan foto' : 'Hapus foto';
  });
    byId('postBody').addEventListener('input', event => {
    byId('charCount').textContent = `${event.target.value.length} / 1600`;
    scheduleDraftSave();
  });
  ['postTitle', 'postTags'].forEach(id => byId(id).addEventListener('input', scheduleDraftSave));
  byId('postCategory').addEventListener('change', scheduleDraftSave);
  byId('drawSize').addEventListener('change', scheduleDraftSave);
  byId('drawTextValue').addEventListener('input', scheduleDraftSave);
  byId('drawTextSize').addEventListener('change', scheduleDraftSave);

  document.querySelectorAll('[data-draw-color]').forEach(button => button.addEventListener('click', () => {
    drawingColor = button.dataset.drawColor;
    eraserActive = false;
    syncDrawingTools();
    document.querySelectorAll('[data-draw-color]').forEach(colorButton => colorButton.classList.toggle('selected', colorButton === button));
    scheduleDraftSave();
  }));
  document.querySelectorAll('[data-draw-tool]').forEach(button => button.addEventListener('click', () => {
    activeDrawTool = button.dataset.drawTool;
    eraserActive = false;
    selectedDrawingObject = null;
    syncDrawingTools();
    redrawCanvas();
    scheduleDraftSave();
  }));
  byId('fillShapeButton').addEventListener('click', () => {
    fillShapes = !fillShapes;
    syncDrawingTools();
    scheduleDraftSave();
  });
  byId('eraserButton').addEventListener('click', () => {
    eraserActive = !eraserActive;
    selectedDrawingObject = null;
    syncDrawingTools();
    redrawCanvas();
  });
  byId('undoDrawing').addEventListener('click', undoCanvasAction);
  byId('redoDrawing').addEventListener('click', redoCanvasAction);
  byId('clearDrawing').addEventListener('click', () => {
    if (!drawingStrokes.length) return;
    const previous = drawingStrokes.slice();
    drawingStrokes = [];
    selectedDrawingObject = null;
    recordDrawingAction({ type: 'clear', previous });
    redrawCanvas();
    scheduleDraftSave();
  });
  byId('deleteDrawingObject').addEventListener('click', deleteSelectedDrawingObject);
  drawingCanvas.addEventListener('pointerdown', event => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (byId('postImage').files?.length) {
      byId('postImage').value = '';
      setPostImagePreview(removeComposerIllustration ? null : originalComposerIllustrationUrl);
      byId('removePostImage').textContent = removeComposerIllustration ? 'Pulihkan foto' : 'Hapus foto';
      drawingStrokes = [];
      drawingUndoActions = [];
      drawingRedoActions = [];
      selectedDrawingObject = null;
    }
    event.preventDefault();
    const point = drawingPointFromEvent(event);
    if (activeDrawTool === 'select' && !eraserActive) {
      beginObjectTransform(point);
      drawingCanvas.setPointerCapture(event.pointerId);
      return;
    }
    if (activeDrawTool === 'text' && !eraserActive) {
      const text = byId('drawTextValue').value.trim();
      if (!text) {
        byId('drawHint').textContent = 'Tulis teks di kotak sebelum memilih tempatnya.';
        return;
      }
      const stroke = {
        tool: 'text', text, fontSize: Number(byId('drawTextSize').value),
        color: drawingColor, width: 1, points: [point]
      };
      drawingStrokes.push(stroke);
      recordDrawingAction({ type: 'stroke', stroke });
      selectedDrawingObject = stroke;
      redrawCanvas();
      scheduleDraftSave();
      drawingCanvas.setPointerCapture(event.pointerId);
      return;
    }
    activeStroke = {
      tool: eraserActive ? 'eraser' : activeDrawTool,
      color: drawingColor,
      erase: eraserActive,
      fill: fillShapes,
      width: Number(byId('drawSize').value),
      points: [point]
    };
    drawingStrokes.push(activeStroke);
    selectedDrawingObject = null;
    drawingCanvas.setPointerCapture(event.pointerId);
    redrawCanvas();
  });
  drawingCanvas.addEventListener('pointermove', event => {
    if (activeTransform) {
      event.preventDefault();
      updateObjectTransform(drawingPointFromEvent(event));
      return;
    }
    if (!activeStroke) return;
    event.preventDefault();
    const point = drawingPointFromEvent(event);
    const previous = activeStroke.points[activeStroke.points.length - 1];
    activeStroke.points.push(point);
    if (activeStroke.tool === 'pen' || activeStroke.tool === 'eraser') {
      paintSegment(drawingContext, activeStroke, previous, point);
    } else {
      redrawCanvas();
    }
  });
  const finishStroke = () => {
    if (finishObjectTransform()) return;
    if (!activeStroke) return;
    const stroke = activeStroke;
    activeStroke = null;
    recordDrawingAction({ type: 'stroke', stroke });
    redrawCanvas();
    scheduleDraftSave();
  };
  drawingCanvas.addEventListener('pointerup', finishStroke);
  drawingCanvas.addEventListener('pointercancel', finishStroke);
  syncDrawingTools();
  redrawCanvas();

  byId('postForm').onsubmit = async event => {
    event.preventDefault();
    if (!requireLogin(editingPostId ? 'mengubah post' : 'membuat post')) return;
    const title = byId('postTitle').value.trim();
    const body = byId('postBody').value.trim();
    const errorEl = byId('postError');
    if (title.length < 4 || body.length < 12) {
      errorEl.textContent = 'Judul minimal 4 karakter dan ceritamu minimal 12 karakter.';
      return;
    }
    const tags = byId('postTags').value.split(',').map(tag => tag.trim().replace(/^#/, '')).filter(Boolean).slice(0, 5);
    const submit = byId('postForm').querySelector('[type="submit"]');
    const wasEditing = Boolean(editingPostId);
    const selectedImage = byId('postImage').files?.[0] || null;
    const previousIllustrationUrl = originalComposerIllustrationUrl;
    const previousIllustrationPath = illustrationStoragePath(previousIllustrationUrl);
    submit.disabled = true;
    errorEl.textContent = '';
    let illustrationPath = null;
    let illustrationCleanupFailed = false;
    try {
      const user = currentUser();
      const changes = { title, body, category: byId('postCategory').value, tags };
      let illustrationUrl = removeComposerIllustration ? null : previousIllustrationUrl;
      if (selectedImage) {
        illustrationPath = user.id + '/' + crypto.randomUUID() + '.png';
        const { error: uploadError } = await supabase.storage
          .from(illustrationBucket)
          .upload(illustrationPath, await preparePostImage(selectedImage), {
            cacheControl: '3600', contentType: 'image/png', upsert: false
          });
        if (uploadError) throw uploadError;
        illustrationUrl = supabase.storage.from(illustrationBucket).getPublicUrl(illustrationPath).data.publicUrl;
      } else if (!wasEditing && drawingStrokes.length) {
        illustrationPath = user.id + '/' + crypto.randomUUID() + '.png';
        const { error: uploadError } = await supabase.storage
          .from(illustrationBucket)
          .upload(illustrationPath, await canvasBlob(), {
            cacheControl: '3600', contentType: 'image/png', upsert: false
          });
        if (uploadError) throw uploadError;
        illustrationUrl = supabase.storage.from(illustrationBucket).getPublicUrl(illustrationPath).data.publicUrl;
      }

      if (wasEditing) {
        const { data, error } = await supabase.from('posts')
          .update({ ...changes, illustration_url: illustrationUrl })
          .eq('id', editingPostId)
          .eq('user_id', user.id)
          .select('id')
          .maybeSingle();
        if (error) throw error;
        if (!data) throw new Error('Post tidak tersedia atau bukan milik akunmu.');
        if (previousIllustrationPath && (selectedImage || removeComposerIllustration)) {
          try {
            const { error: cleanupError } = await supabase.storage
              .from(illustrationBucket)
              .remove([previousIllustrationPath]);
            illustrationCleanupFailed = Boolean(cleanupError);
          } catch {
            illustrationCleanupFailed = true;
          }
        }
      } else {
        const { error } = await supabase.from('posts').insert({
          ...changes, user_id: user.id, illustration_url: illustrationUrl
        });
        if (error) throw error;
      }
    } catch (error) {
      if (illustrationPath) {
        try {
          await supabase.storage.from(illustrationBucket).remove([illustrationPath]);
        } catch {}
      }
      errorEl.textContent = friendlyError(error);
      submit.disabled = false;
      return;
    }
    submit.disabled = false;
    if (!wasEditing) clearComposerDraft();
    setPostImagePreview(null);
    byId('postImage').value = '';
    originalComposerIllustrationUrl = null;
    removeComposerIllustration = false;
    editingPostId = null;
    hideModal('postBackdrop');
    activeFilter = 'all';
    searchQuery = '';
    byId('searchInput').value = '';
    setFilter('all');
    await refreshPosts();
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (illustrationCleanupFailed) {
      toast('Post tersimpan, tetapi foto lama belum berhasil dihapus.');
    } else {
      toast(wasEditing ? 'Perubahan post berhasil disimpan.' : 'Ceritamu sudah terbit. Terima kasih sudah berbagi!');
    }
  };

  byId('searchInput').addEventListener('input', event => {
    searchQuery = event.target.value.trim().toLowerCase();
    render();
  });
  byId('sortSelect').addEventListener('change', render);
  document.querySelectorAll('.follow-btn').forEach(button => button.onclick = () => {
    if (!requireLogin('mengikuti anggota')) return;
    toast('Fitur mengikuti anggota akan segera hadir.');
  });

  async function init() {
    if (!supabase) {
      setSetupNotice('Tambahkan URL dan publishable key Supabase yang valid di supabase-config.js untuk mengaktifkan akun.');
      loadBookmarkData();
      render();
      return;
    }
    const { data, error } = await supabase.auth.getSession();
    if (error) setSetupNotice(`Tidak bisa memeriksa sesi: ${friendlyError(error)}`);
    authUser = data?.session?.user || null;
    loadBookmarkData();
    render();
    await refreshPosts();
    await refreshNotifications();
    subscribeToNotifications();
    window.addEventListener('focus', refreshNotifications);
    supabase.auth.onAuthStateChange((_event, session) => {
      authUser = session?.user || null;
      loadBookmarkData();
      notifications = [];
      notificationError = '';
      notificationOpen = false;
      render();
      subscribeToNotifications();
      setTimeout(() => {
        refreshPosts();
        refreshNotifications();
      }, 0);
    });
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register(new URL('./sw.js', document.baseURI))
        .catch(error => console.info('Ruang Imajinasi service worker is unavailable:', error));
    });
  }

  init();
})();

