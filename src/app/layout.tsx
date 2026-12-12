import type { Metadata } from "next";
import Script from "next/script";
import "./globals.css";

export const metadata: Metadata = {
  title: "Siddhi Vinayak Creation — Clothing Manufacturing ERP & Accounting",
  description: "Private ERP & Double-Entry Accounting System for Siddhi Vinayak Creation",
};

const STRIP_EXTENSION_ATTRS_SCRIPT = `(function(){try{var attrs=['bis_skin_checked','bis_register'];var cleanEl=function(el){if(!el||!el.removeAttribute)return;for(var i=0;i<attrs.length;i++){if(el.hasAttribute&&el.hasAttribute(attrs[i]))el.removeAttribute(attrs[i]);}};var cleanTree=function(root){if(!root||!root.querySelectorAll)return;cleanEl(root);for(var i=0;i<attrs.length;i++){var list=root.querySelectorAll('['+attrs[i]+']');for(var j=0;j<list.length;j++)list[j].removeAttribute(attrs[i]);}};cleanTree(document.documentElement);if(typeof MutationObserver!=='undefined'){var obs=new MutationObserver(function(muts){for(var i=0;i<muts.length;i++){var m=muts[i];if(m.type==='attributes'){cleanEl(m.target);}else if(m.addedNodes){for(var j=0;j<m.addedNodes.length;j++)cleanTree(m.addedNodes[j]);}}});obs.observe(document.documentElement,{attributes:true,attributeFilter:attrs,childList:true,subtree:true});setTimeout(function(){obs.disconnect();},4000);}}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="min-h-screen antialiased" suppressHydrationWarning>
        <Script id="strip-ext-attrs" strategy="beforeInteractive">
          {STRIP_EXTENSION_ATTRS_SCRIPT}
        </Script>
        {children}
      </body>
    </html>
  );
}
