
from http.server import BaseHTTPRequestHandler, HTTPServer
class H(BaseHTTPRequestHandler):
    def do_POST(self):
        l=int(self.headers.get('Content-Length',0))
        body=self.rfile.read(l).decode()
        print("\n---Webhook---")
        print("Headers:", dict(self.headers))
        print("Body:", body)
        self.send_response(200); self.end_headers(); self.wfile.write(b"ok")
HTTPServer(("localhost",9000), H).serve_forever()

