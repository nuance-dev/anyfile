//Draws bright lines until you press a key.
#define LINES_NUM	64

class Line
{
  I64 x1,y1,x2,y2,color;
};

U0 RandLine(Line *l,CTask *task)
{
  l->x1=RandU32%task->pix_width;
  l->y1=RandU32%task->pix_height;
  l->x2=RandU32%task->pix_width;
  l->y2=RandU32%task->pix_height;
  l->color=RandU16%COLORS_NUM;
}

U0 Lines()
{
  CDC *dc=DCAlias;
  Line l;
  I64 i;
  "Press a key to stop.\n";
  do {
    for (i=0;i<LINES_NUM;i++) {
      RandLine(&l,Fs);
      dc->color=l.color;
      GrLine(dc,l.x1,l.y1,l.x2,l.y2);
    }
    Sleep(50);
  } while (!ScanChar);
  DCFill;
  DCDel(dc);
}

Lines;
