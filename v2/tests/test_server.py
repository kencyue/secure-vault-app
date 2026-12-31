import tempfile, unittest, base64, uuid
from pathlib import Path
from server import Store, Denied, Conflict, Gateway

def b64(x):return base64.b64encode(x).decode()
BOX={'v':2,'iv':b64(b'0'*12),'ct':b64(b'0'*32)}
class StoreTest(unittest.TestCase):
 def test_auth_and_conflict(self):
  with tempfile.TemporaryDirectory() as d:
   s=Store(Path(d)/'vault.sqlite');t=s.provision();i=str(uuid.uuid4());sync=b64(b'x'*32);env={'v':2,'id':i,'salt':b64(b's'*16),'master':BOX,'recovery':BOX}
   with self.assertRaises(Denied):s.setup('wrong',env,sync,BOX)
   s.setup(t,env,sync,BOX)
   with self.assertRaises(Denied):s.setup(t,env,sync,BOX)
   with self.assertRaises(Denied):s.get(i,'bad')
   self.assertEqual(s.get(i,sync)['revision'],1)
   self.assertEqual(s.put(i,sync,1,BOX)['revision'],2)
   with self.assertRaises(Conflict):s.put(i,sync,1,BOX)
   with self.assertRaises(Conflict):s.provision()
   new_salt=b64(b'n'*16);new_master={**BOX,'iv':b64(b'1'*12)}
   with self.assertRaises(Denied):s.change_master(i,'bad',env['salt'],BOX,new_salt,new_master)
   changed=s.change_master(i,sync,env['salt'],BOX,new_salt,new_master)
   self.assertEqual(changed['master'],new_master);self.assertEqual(changed['recovery'],BOX)
   self.assertEqual(s.get(i,sync)['revision'],2)
   with self.assertRaises(Conflict):s.change_master(i,sync,env['salt'],BOX,new_salt,new_master)
   self.assertNotIn(sync,(Path(d)/'vault.sqlite').read_bytes().decode('latin1'))
 def test_gateway_change(self):
  with tempfile.TemporaryDirectory() as d:
   p=Path(d)/'htpasswd';p.write_text('ken:'+Gateway.hash('fictional-old-only-123')+'\n')
   g=Gateway(p);original=p.read_bytes()
   with self.assertRaises(Denied):g.change('ken','wrong','test','fictional-new-only-123')
   self.assertEqual(p.read_bytes(),original)
   self.assertEqual(g.change('ken','fictional-old-only-123','test','fictional-new-only-123'),{'changed':True})
   self.assertTrue(p.read_text().startswith('test:$6$'));self.assertNotIn('fictional-new-only-123',p.read_text())
   with self.assertRaises(Denied):g.change('ken','fictional-old-only-123','test','fictional-new-only-456')
if __name__=='__main__':unittest.main()
