/*
 * The questions a client may ask about shared folders
 */
const MNTPATHLEN = 1024;
const FHSIZE     = 32;

typedef opaque fhandle[FHSIZE];
typedef string dirpath<MNTPATHLEN>;

union fhstatus switch (unsigned status) {
case 0:
    fhandle directory;
default:
    void;
};

typedef struct exportnode *exportlist;
struct exportnode {
    dirpath    ex_dir;
    exportlist ex_next;
};

program MOUNTPROG {
    version MOUNTVERS {
        void       MOUNTPROC_NULL(void)    = 0;
        fhstatus   MOUNTPROC_MNT(dirpath)  = 1;
        void       MOUNTPROC_UMNT(dirpath) = 3;
        exportlist MOUNTPROC_EXPORT(void)  = 5;
    } = 1;
} = 100005;
