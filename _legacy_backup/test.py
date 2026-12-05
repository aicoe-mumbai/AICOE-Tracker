import requests

url = "https://vpwpdecom.ltdic.com/services/DirectoryService.asmx/getAuthentication"

params = {
    "uid": "20340595",
    "pwd": "your_password"
}

r = requests.get(url, params=params, verify=False)

print("Status:", r.status_code)
print(r.text[:1000])