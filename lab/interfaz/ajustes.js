// Mantener los ajustes de la versión principal intactos.
export const prefs={
 getItem:k=>localStorage.getItem('lab:'+k),
 setItem:(k,v)=>localStorage.setItem('lab:'+k,v),
 removeItem:k=>localStorage.removeItem('lab:'+k)
};
