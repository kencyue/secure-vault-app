import tempfile, unittest, base64, uuid
from pathlib import Path
from server import Store, Denied, Conflict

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
   self.assertNotIn(sync,(Path(d)/'vault.sqlite').read_bytes().decode('latin1'))
if __name__=='__main__':unittest.main()
