# REF TIMER PRO - Web版

プロサッカー審判専用タイマー（PWA版）

## 🌟 特徴

- ✅ **Windows, Mac, iPad, Apple Watch対応**
- ✅ **オフラインで動作**（PWA）
- ✅ **Date-based タイマー**（時間がズレない）
- ✅ **ハプティクスフィードバック**（バイブレーション）
- ✅ **高コントラストUI**（屋外視認性）
- ✅ **インストール不要**（ブラウザで動く）

---

## 🚀 使い方

### 方法1: ローカルサーバーで起動（推奨）

#### Windows（PowerShell）:
```powershell
cd C:\Users\Abe_Yuki\Documents\MyNewApp\RefTimerPro-Web
python -m http.server 8000
```

または Node.js:
```bash
cd /c/Users/Abe_Yuki/Documents/MyNewApp/RefTimerPro-Web
npx serve
```

#### ブラウザで開く:
```
http://localhost:8000
```

---

### 方法2: ファイルを直接開く

`index.html` をブラウザにドラッグ&ドロップ

**注意**: Service Worker（オフライン機能）はローカルサーバーが必要

---

## 📱 iPadでテスト

### 1. 同じWi-Fiに接続

WindowsとiPadを同じWi-Fiネットワークに接続

### 2. Windows IPアドレスを確認

```powershell
ipconfig
```

例: `192.168.1.100`

### 3. iPadのSafariで開く

```
http://192.168.1.100:8000
```

### 4. ホーム画面に追加

1. Safariで開く
2. 共有ボタン → **「ホーム画面に追加」**
3. アプリのようにアクセス可能

---

## ⌚ Apple Watch Ultraでテスト

### 方法A: Safari経由（推奨）

1. iPadと同じ方法でiPhoneにインストール
2. iPhoneでURLを開く
3. Apple Watch UltraのSafariアプリで同じURLを開く

### 方法B: QRコード経由

1. QRコード生成サイトで `http://192.168.1.100:8000` のQRコードを作成
2. Apple Watch Ultraのカメラでスキャン

### 制限事項

- Apple WatchのSafariは機能制限あり
- 完全なネイティブアプリと比べると制限される
- 基本的なタイマー機能は動作

---

## 🎨 機能一覧

### タイマー機能
- ✅ 前半/後半（設定可能: 40/45/50分）
- ✅ ハーフタイム（10/15/20分）
- ✅ アディショナルタイム
- ✅ ウォーターブレイク
- ✅ 残り1分警告バイブ

### スコア管理
- ✅ タップでゴール追加
- ✅ 長押しでゴール削除
- ✅ チーム名設定
- ✅ チームカラー設定（10色）

### PWA機能
- ✅ オフライン動作
- ✅ ホーム画面追加
- ✅ フルスクリーン表示
- ✅ 自動保存（LocalStorage）

---

## 🧪 テスト項目

### 基本動作
- [ ] タイマーが正確にカウントアップ
- [ ] 再生/停止が機能
- [ ] スコアのタップ/長押しが動作
- [ ] 設定が保存される

### ハプティクス
- [ ] ゴール時にバイブレーション
- [ ] 残り1分で2回バイブレーション
- [ ] タイムアップで3回バイブレーション

### PWA
- [ ] オフラインで動作
- [ ] ホーム画面アイコンが表示
- [ ] フルスクリーンで起動

---

## 🔧 カスタマイズ

### 色の変更

`style.css` の `:root` セクション:

```css
:root {
    --color-primary: #00ff88;  /* メインカラー */
    --color-bg: #000000;       /* 背景色 */
}
```

### タイマー更新頻度

`app.js` の `setInterval`:

```javascript
this.timerInterval = setInterval(() => this.updateTime(), 100); // 100ms = 0.1秒
```

---

## 📂 ファイル構成

```
RefTimerPro-Web/
├── index.html          # メインHTML
├── style.css           # スタイルシート
├── app.js              # タイマーロジック
├── manifest.json       # PWA設定
├── service-worker.js   # オフライン対応
└── README.md           # このファイル
```

---

## 🌐 本番デプロイ（オプション）

### 無料ホスティングサービス

#### Netlify（推奨）
1. [Netlify](https://www.netlify.com/) にサインアップ
2. フォルダをドラッグ&ドロップ
3. URLが発行される（例: `https://ref-timer-pro.netlify.app`）

#### GitHub Pages
1. GitHubにリポジトリ作成
2. ファイルをpush
3. Settings → Pages → 有効化

#### Vercel
1. [Vercel](https://vercel.com/) にサインアップ
2. フォルダをインポート
3. 自動デプロイ

---

## 🐛 トラブルシューティング

### Service Workerが動かない
→ ローカルサーバー（http://localhost）で起動してください

### iPadで表示されない
→ WindowsのファイアウォールでPort 8000を許可

### ハプティクスが動かない
→ ブラウザの設定で「バイブレーション」を許可

### 画面が真っ黒
→ ブラウザのコンソール（F12）でエラーを確認

---

## 🎉 完成！

これでWindows、iPad、Apple Watch Ultraのすべてで使えるプロ審判用タイマーが完成しました！

**テスト開始:**
```bash
cd /c/Users/Abe_Yuki/Documents/MyNewApp/RefTimerPro-Web
python -m http.server 8000
```

ブラウザで `http://localhost:8000` を開く

---

## 📞 サポート

問題があれば、エラーメッセージを確認してください。

**ログ確認:**
- ブラウザ: F12 → Console タブ
- Service Worker: F12 → Application → Service Workers
