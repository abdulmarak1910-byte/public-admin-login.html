# public-admin-login.html
git commit --amend

<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Admin Login | เรื่องเหล้า คาราโอเกะ</title>
  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      min-height: 100vh;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #101010;
      font-family: Arial, sans-serif;
      color: white;
      padding: 20px;
    }
    .login-box {
      width: 100%;
      max-width: 390px;
      padding: 35px;
      background: #1c1c1c;
      border: 1px solid #b58b35;
      border-radius: 15px;
      text-align: center;
    }
    h2 { color: #d6ae55; }
    input {
      width: 100%;
      padding: 14px;
      margin: 10px 0;
      background: #292929;
      border: 1px solid #555;
      border-radius: 7px;
      color: white;
    }
    button {
      width: 100%;
      padding: 14px;
      margin-top: 15px;
      background: #c49a43;
      border: 0;
      border-radius: 7px;
      font-weight: bold;
      cursor: pointer;
    }
    #message { color: #ff7777; }
  </style>
</head>
<body>
  <div class="login-box">
    <h2>เรื่องเหล้า คาราโอเกะ</h2>
    <p>ระบบผู้ดูแลร้าน (ADMIN)</p>

    <form id="loginForm">
      <input id="username" type="text"
        placeholder="ชื่อผู้ใช้" required>

      <input id="password" type="password"
        placeholder="รหัสผ่าน" required>

      <button type="submit">เข้าสู่ระบบ</button>
    </form>

    <p id="message"></p>
  </div>

  <script>
    document.getElementById("loginForm")
      .addEventListener("submit", async function(e) {
        e.preventDefault();

        const username =
          document.getElementById("username").value;
        const password =
          document.getElementById("password").value;

        try {
          const response = await fetch("/api/admin/login", {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({ username, password })
          });

          const result = await response.json();

          if (response.ok) {
            window.location.href = "/admin/dashboard.html";
          } else {
            document.getElementById("message").textContent =
              result.message || "เข้าสู่ระบบไม่สำเร็จ";
          }
        } catch (error) {
          document.getElementById("message").textContent =
            "ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์ได้";
        }
      });
  </script>
</body>
</html> 
Name your file public/admin/login.html
