import sqlite3, unittest, tempfile, threading
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
SQL=(ROOT/'migrations/0001_booking.sql').read_text()
class BookingTest(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.path=self.tmp.name+'/db';self.conn=sqlite3.connect(self.path);self.conn.executescript(SQL)
 def tearDown(self): self.conn.close();self.tmp.cleanup()
 def insert(self,id,start,end,status='confirmed',kind='booking',conn=None):
  c=conn or self.conn
  c.execute("INSERT INTO appointments(id,day,start,end,kind,status,source) VALUES(?,'2027-01-04',?,?,?,?, 'admin')",(id,start,end,kind,status));c.commit()
 def test_overlap_block_and_cancellation(self):
  self.insert('one',540,720)
  with self.assertRaisesRegex(sqlite3.IntegrityError,'SLOT_CONFLICT'):self.insert('two',600,800)
  with self.assertRaisesRegex(sqlite3.IntegrityError,'SLOT_CONFLICT'):self.insert('block',0,1440,'blocked','block')
  self.insert('adjacent',720,900)
  self.conn.execute("UPDATE appointments SET status='cancelled' WHERE id='one'");self.conn.commit()
  self.insert('replacement',540,720)
 def test_day_block(self):
  self.insert('block',0,1440,'blocked','block')
  with self.assertRaisesRegex(sqlite3.IntegrityError,'SLOT_CONFLICT'):self.insert('one',540,720)
 def test_concurrent_writes(self):
  barrier=threading.Barrier(2);out=[]
  def write(i):
   c=sqlite3.connect(self.path,timeout=10);barrier.wait()
   try:self.insert(i,540,720,conn=c);out.append('ok')
   except sqlite3.IntegrityError:out.append('conflict')
   finally:c.close()
  ts=[threading.Thread(target=write,args=(str(i),)) for i in range(2)]
  for t in ts:t.start()
  for t in ts:t.join()
  self.assertCountEqual(out,['ok','conflict'])
 def test_native_links(self):
  for path in ['index.html','assets/js/app.js','admin/index.html']:
   text=(ROOT/path).read_text()
   self.assertNotIn('square.site/book',text);self.assertNotIn('book.squareup.com',text);self.assertNotIn('app.squareup.com/dashboard',text)
if __name__=='__main__':unittest.main()
