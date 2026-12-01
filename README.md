# 손글씨 애니메이션 만들기

종이에 쓴 글씨를 사진으로 올리면 **글씨만 남기고**, 쓰는 모습의 짧은 **GIF·영상(mp4/webm)** 으로 만들어 주는 웹사이트입니다.

- 서버가 없습니다. 사진은 **브라우저 안에서만** 처리되고 어디로도 전송되지 않습니다.
- 설치·빌드가 없습니다(순수 HTML/CSS/JS). 그대로 GitHub Pages 에 올릴 수 있습니다.

## 쓰는 방법
1. 사진 올리기(폰에서는 카메라로 바로 촬영 가능) 또는 "샘플로 해보기"
2. "글씨 잡는 정도", 색, 배경, 움직임(펜으로 쓰듯 / 한 줄씩 / 번지듯), 시간, 크기 조절
3. GIF 만들기 · 영상 만들기 · 글씨만 PNG(투명) 저장

잘 찍는 요령: 종이가 화면을 꽉 채우게, 밝은 곳에서 그림자 없이, 진한 펜(검정·파랑)으로.

## 로컬에서 실행
```powershell
cd D:\ai\20_handwriting_gif
python -m http.server 8770 --bind 127.0.0.1
```
브라우저에서 http://127.0.0.1:8770 (`index.html` 을 더블클릭해도 열리지만, 일부 기능은 서버 주소에서 확실히 동작합니다)

## 시험
```powershell
node --test tests/*.test.js
```
- `tests/gif.test.js`: 만든 GIF 를 따로 작성한 해독기로 풀어 원본과 같은지 확인
- `tests/ink.test.js`: 가짜 사진(그림자·잡티·연한 글씨)에서 글씨 추출·순서·시간표 확인

## 구조
| 파일 | 역할 |
| --- | --- |
| `ink.js` | 글씨 추출(조명 보정, 이력 문턱, 잡티 제거, 자르기), 글자 덩어리·읽는 순서, 애니메이션 시간표 |
| `gif.js` | 외부 라이브러리 없는 GIF 인코더(LZW) |
| `app.js` | 화면 동작, 미리보기, GIF·영상·PNG 저장 |
| `index.html`, `style.css` | 화면 |

## 알고 있는 한계 (다음 개선 후보)
- **획 순서를 실제로 복원하지는 않습니다.** 글자 덩어리를 읽는 순서로 왼쪽→오른쪽으로 쓸어 나타나게 합니다(펜 표시는 그 위치를 따라감).
- 종이가 많이 기울었거나 비스듬히 찍힌 사진의 **원근 보정은 없습니다**(모서리 4점 지정 기능은 후보).
- 줄 있는 공책의 진한 줄은 글씨와 함께 남을 수 있습니다. 옅은 줄은 "글씨 잡는 정도"를 내려 제거합니다.
- 투명 GIF 는 1비트 투명이라 글씨 가장자리가 계단처럼 보일 수 있습니다(배경색을 주면 부드럽습니다).
- 영상의 투명 배경은 지원하지 않아 흰색으로 저장됩니다. mp4 는 브라우저가 지원할 때만(Chrome 계열), 아니면 webm.
- 아이폰 HEIC 사진은 일부 브라우저에서 열리지 않습니다(JPG 로 저장해서 올리세요).

## GitHub 에 올려서 주소(URL)로 보기 (GitHub Pages)
1. GitHub 에서 새 저장소 만들기(예: `handwriting-gif`, 비어 있는 상태로)
2. 이 폴더에서:
   ```powershell
   git remote add origin https://github.com/<내아이디>/handwriting-gif.git
   git branch -M main
   git push -u origin main
   ```
3. 저장소 **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: main / (root) → Save**
4. 1~2분 뒤 `https://<내아이디>.github.io/handwriting-gif/` 로 접속
