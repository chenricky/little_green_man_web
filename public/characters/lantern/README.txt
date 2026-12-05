深海燈籠寶（Deep-Sea Lantern Baby）— 2D & 3D 遊戲角色完整交付包
====================================================================

一、色票清單（Color Palette）
-----------------------------
- 身體頂部（亮薰衣草紫）：#9B6BFF  rgb(155, 107, 255)
- 身體中段（薰衣草紫）  ：#7F5AF0  rgb(127, 90, 240)
- 身體底部（藍紫色）    ：#667EEA  rgb(102, 126, 234)
- 腹部高光（淺水藍）    ：#A8FFFF  rgb(168, 255, 255)
- 腹部漸層（發光水藍）  ：#60EBFF  rgb(96, 235, 255)
- 史萊姆花紋（水藍斑點）：#64E9FF  rgb(100, 233, 255)
- 觸角球核心（自發光）  ：#D8FFFF  rgb(216, 255, 255)
- 觸角球邊緣／光暈色    ：#4DF3FF  rgb(77, 243, 255)
- 腮紅（珊瑚粉）        ：#FF8DA1  rgb(255, 141, 161) / 輪廓 #E06680
- 眼睛底色（深靛藍）    ：#1E1B3A  rgb(30, 27, 58)
- 眼睛下部反光（水藍）  ：#60EBFF  rgb(96, 235, 255)
- 眼睛反光點（純白）    ：#FFFFFF  rgb(255, 255, 255)
- 嘴巴內部／舌頭        ：#1E1B3A / #FF8FA3
- 腳部漸層（藍紫）      ：#7A88EC → #5C6CD6
- 2D 輪廓線（深靛紫）   ：#3B2868  rgb(59, 40, 104)

二、尺寸與座標規格
------------------
- 身體尺寸：寬 28 × 高 34 × 深 28 遊戲單位（2D 以 1 單位 = 32 px 繪製 → 896 × 1088 px）
- 含觸角總高度：約 45.2 遊戲單位（≤ 46）
- 3D 座標系：Y 軸朝上、正面朝 +Z、右手座標系；原點 (0, 0, 0) 位於兩腳底部正中間（腳底貼地 Y=0）
- 3D 變換：所有物件皆已套用變換（scale = [1,1,1], rotation = [0,0,0,1]）
- 3D 三角面總數：2,794 個（≤ 4,000）
- 3D 材質數：5 個 PBR 材質（mat_body, mat_orb, mat_orb_glow, mat_face, mat_limbs），貼圖皆為 512×512 PNG
- GLB 檔案大小：190,612 bytes（< 1 MB）

三、物件清單與用途（2D 與 3D 命名完全一致）
-------------------------------------------
root（3D 根節點）
├─ body              空白梨形身體（含腹部發光色與史萊姆花紋，無五官、無觸角）
├─ antenna           觸角細莖（轉軸在根部：2D 裁切圖最底部中央 [0.5, 1.0]；3D 局部原點在根部）
├─ orb               觸角頂端發光球（3D 使用 emissive 自發光材質）
├─ orb_glow          發光球光暈（獨立貼片，3D 為朝向 +Z 的透明平面，可在 Three.js 中設為 billboard）
├─ eye_L_open / eye_R_open         睜眼（預設顯示；2D 不含反光點）
├─ eye_highlight_L / eye_highlight_R  眼睛白色反光點（獨立物件，方便眼神微動）
├─ eye_L_closed / eye_R_closed     閉眼（眨眼用，預設隱藏）
├─ eye_L_happy / eye_R_happy       開心瞇眼 ^ ^（預設隱藏）
├─ eye_L_dizzy / eye_R_dizzy       頭暈旋渦（預設隱藏）
├─ cheek_L / cheek_R               左右腮紅
├─ mouth_smile                     微笑（預設顯示）
├─ mouth_surprised                 圓形驚訝（預設隱藏）
├─ mouth_laugh                     大笑張嘴（預設隱藏）
├─ foot_L / foot_R                 左右圓腳（貼地 Y=0）
└─ hand_L / hand_R                 左右小圓手（爬樓梯、懸掛、跳躍時顯示）

四、Three.js 載入預設隱藏表情範例
---------------------------------
glTF 2.0 節點已於 extras 寫入預設可見狀態（visible: true/false），Three.js 載入後只需：
```js
gltf.scene.traverse((obj) => {
  if (obj.userData && typeof obj.userData.visible === 'boolean') {
    obj.visible = obj.userData.visible;
  }
});
```
（註：因環境不含 Blender/FBX 軟體，3D 原始檔以標準 glTF 2.0 `.glb` 與獨立 512×512 貼圖原檔交付，`.glb` 可直接匯入 Blender 編輯並另存 `.blend`。）
